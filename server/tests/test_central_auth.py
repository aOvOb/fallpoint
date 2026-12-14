"""AUTH_MODE=central: 중앙 시작과 콜백, 실패 사유, 교환 응답 서명, events, 서명 기준값."""
import hashlib
import hmac
import json
import os
import re
import unittest
import urllib.parse

from support import TestServer, b64u, sample_save
import fallpoint_api as fp

SECRET = b"fallpoint-test-secret-0123456789abcdef"
PUBLIC = fp.ACCT_DEFAULT_PUBLIC
CALLBACK = "/api/auth/callback"
SUB = "a1_" + "A" * 43


class FakeCentral:
    """중앙의 /token 대역. 서명을 검사하고 코드에 묶인 값을 확인한 뒤 서명한 응답을 돌려준다."""

    def __init__(self, secret=SECRET):
        self.secret = secret
        self.calls = []
        self.sub = SUB
        self.mode = "ok"            # ok, down, status400, status500, badsig, replaysig, nosig
        self.codes = {}

    def __call__(self, url, headers, body):
        self.calls.append((url, headers, body))
        if self.mode == "down":
            raise OSError("연결 안 됨")
        if self.mode == "status400":
            return 400, {}, b'{"error":"invalid_grant"}'
        if self.mode == "status500":
            return 500, {}, b"{}"
        m = fp.ACCT_AUTH.fullmatch(headers["Authorization"])
        assert m and m.group(1) == "fallpoint", headers
        path = urllib.parse.urlparse(url).path
        assert url == fp.ACCT_DEFAULT_INTERNAL + "/token"
        assert m.group(4) == fp.acct_sign(self.secret, "req", path, int(m.group(2)), m.group(3), body)
        out = json.dumps({"sub": self.sub, "auth_time": 1}, separators=(",", ":")).encode()
        ts = int(m.group(2))
        sig = fp.acct_sign_response(self.secret, m.group(3), ts, out)
        if self.mode == "badsig":
            sig = fp.acct_sign_response(self.secret, "x" * 22, ts, out)
        if self.mode == "replaysig":
            out = out.replace(b"A", b"B")
        if self.mode == "nosig":
            return 200, {}, out
        return 200, {"x-acct-sig": "ts=%d, sig=%s" % (ts, sig)}, out


class CentralBase(unittest.TestCase):
    def setUp(self):
        self.central = FakeCentral()
        self.srv = TestServer(auth_mode="central", acct_post=self.central, acct_secret=SECRET)
        self.c = self.srv.client()

    def tearDown(self):
        self.srv.close()

    def db(self, sql, args=()):
        with self.srv.app.db.read() as c:
            return [tuple(r) for r in c.execute(sql, args).fetchall()]

    def start(self, c=None, path="/api/auth/start"):
        r = (c or self.c).get(path)
        self.assertEqual(r.status, 302)
        q = {k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlparse(r.header("location")).query).items()}
        return r, q

    def callback(self, state, c=None, **extra):
        qs = {"code": "CODE123", "state": state}
        qs.update(extra)
        return (c or self.c).get(CALLBACK + "?" + urllib.parse.urlencode(qs))

    def reason(self, r):
        self.assertEqual(r.status, 303)
        q = urllib.parse.parse_qs(urllib.parse.urlparse(r.header("location")).query)
        self.assertEqual(q["login"], ["fail"], r.header("location"))
        return q["r"][0]

    def assert_no_user(self):
        self.assertEqual(self.db("SELECT COUNT(*) FROM users"), [(0,)])
        self.assertEqual(self.db("SELECT COUNT(*) FROM sessions"), [(0,)])


class StartTest(CentralBase):
    def test_start_redirects_to_central_with_pkce_and_lax_cookie(self):
        r, q = self.start()
        self.assertTrue(r.header("location").startswith(PUBLIC + "/authorize?"))
        self.assertEqual(q["client_id"], "fallpoint")
        self.assertEqual(q["redirect_uri"], self.srv.origin + CALLBACK)
        self.assertEqual((q["response_type"], q["code_challenge_method"]), ("code", "S256"))
        self.assertNotIn("prompt", q)
        cookie = r.all_headers("set-cookie")
        self.assertEqual(len(cookie), 1)
        m = re.fullmatch(r"__Host-fp_login=([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43}); Path=/; Max-Age=600; "
                         r"HttpOnly; Secure; SameSite=Lax", cookie[0])
        self.assertTrue(m, cookie)
        self.assertEqual(m.group(1), q["state"])
        challenge = b64u(hashlib.sha256(m.group(2).encode()).digest())
        self.assertEqual(q["code_challenge"], challenge)

    def test_switch_adds_prompt_login(self):
        _, q = self.start(path="/api/auth/start?switch=1")
        self.assertEqual(q["prompt"], "login")

    def test_unavailable_without_secret_or_before_ready(self):
        os.remove(self.srv.cfg.acct_secret_file)
        r = self.c.get("/api/auth/start")
        self.assertEqual((r.status, r.header("location")), (303, "/?login=fail&r=unavailable"))
        self.assertIs(self.c.get("/api/health").json["login"], False)
        with open(self.srv.cfg.acct_secret_file, "wb") as f:
            f.write(SECRET)
        self.assertIs(self.c.get("/api/health").json["login"], True)
        self.srv.cfg.login_ready = False
        self.assertIs(self.c.get("/api/health").json["login"], False)


class CallbackTest(CentralBase):
    def test_success_creates_session_and_hashes_sub(self):
        _, q = self.start()
        r = self.callback(q["state"])
        self.assertEqual((r.status, r.header("location")), (303, "/?login=ok"))
        sc = r.all_headers("set-cookie")
        self.assertEqual(sc[0], "__Host-fp_login=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax")
        self.assertTrue(re.fullmatch(r"__Host-fp_s=[A-Za-z0-9_-]{43}; Path=/; Max-Age=15552000; HttpOnly; Secure; "
                                     r"SameSite=Lax", sc[1]), sc[1])
        self.assertEqual(self.c.get("/api/me").status, 200)
        want = hmac.new(self.srv.app.pepper, SUB.encode(), hashlib.sha256).hexdigest()
        self.assertEqual(self.db("SELECT sub_hash FROM users"), [(want,)])
        url, headers, body = self.central.calls[0]
        sent = json.loads(body)
        self.assertEqual(sent["code"], "CODE123")
        self.assertEqual(sent["redirect_uri"], self.srv.origin + CALLBACK)
        verifier = self.c.jar.get("__Host-fp_login")
        self.assertIsNone(verifier)         # 로그인 쿠키는 지워졌다
        self.assertEqual(b64u(hashlib.sha256(sent["code_verifier"].encode()).digest()), q["code_challenge"])

    def test_same_sub_same_user(self):
        for c in (self.c, self.srv.client()):
            _, q = self.start(c)
            self.assertEqual(self.callback(q["state"], c).header("location"), "/?login=ok")
        self.assertEqual(self.db("SELECT COUNT(*) FROM users"), [(1,)])

    def test_state_mismatch_and_missing_cookie(self):
        _, q = self.start()
        self.assertEqual(self.reason(self.callback("other" * 8)), "state")
        c2 = self.srv.client()
        self.assertEqual(self.reason(self.callback(q["state"], c2)), "state")       # 쿠키 없음
        self.assertEqual(self.reason(self.c.get(CALLBACK + "?code=x")), "state")       # state 없음
        self.assertEqual(self.central.calls, [])
        self.assert_no_user()

    def test_error_codes(self):
        _, q = self.start()
        r = self.c.get(CALLBACK + "?" + urllib.parse.urlencode({"state": q["state"], "error": "access_denied"}))
        self.assertEqual(self.reason(r), "denied")
        _, q = self.start()
        r = self.c.get(CALLBACK + "?" + urllib.parse.urlencode({"state": q["state"], "error": "temporarily_unavailable"}))
        self.assertEqual(self.reason(r), "unavailable")
        _, q = self.start()
        r = self.c.get(CALLBACK + "?" + urllib.parse.urlencode({"state": q["state"]}))       # 코드 없음
        self.assertEqual(self.reason(r), "invalid")
        self.assertEqual(self.central.calls, [])
        self.assert_no_user()

    def test_exchange_failures(self):
        cases = {"down": "exchange", "status500": "exchange", "status400": "invalid", "badsig": "exchange",
                 "nosig": "exchange", "replaysig": "exchange"}
        for mode, want in cases.items():
            self.central.mode = mode
            c = self.srv.client()
            _, q = self.start(c)
            self.assertEqual(self.reason(self.callback(q["state"], c)), want, mode)
        self.assert_no_user()

    def test_old_response_ts_is_rejected(self):
        _, q = self.start()
        orig = self.central.__call__
        central = self.central

        def stale(url, headers, body):
            st, rh, out = orig(url, headers, body)
            ts = int(self.srv.clock()) - 400
            rh = {"x-acct-sig": "ts=%d, sig=%s" % (ts, fp.acct_sign_response(SECRET, fp.ACCT_AUTH.fullmatch(
                headers["Authorization"]).group(3), ts, out))}
            return st, rh, out

        self.srv.app.acct_post = stale
        self.assertEqual(self.reason(self.callback(q["state"])), "exchange")

    def test_callback_methods_by_mode(self):
        r = self.c.request("POST", CALLBACK, raw_body=b"state=x", ctype="application/x-www-form-urlencoded", origin=False)
        self.assertEqual(r.status, 404)
        g = TestServer()                         # google 모드에서 GET 콜백은 없는 경로
        try:
            self.assertEqual(g.client().get(CALLBACK + "?code=x&state=y").status, 404)
        finally:
            g.close()

    def test_callback_rate_limit_goes_back_to_game(self):
        self.srv.clock.freeze()
        c = self.srv.client(ip="10.9.9.1")
        codes = [c.get(CALLBACK + "?state=x").status for _ in range(11)]
        self.assertEqual(codes, [303] * 11)
        self.assertEqual(c.get(CALLBACK + "?state=x").header("location"), "/?login=fail&r=rate")

    def test_new_account_rate_limit_is_rate(self):
        c = self.srv.client(ip="10.9.9.2")
        results = []
        for i in range(6):
            self.srv.clock.advance(30)
            self.central.sub = "a1_" + chr(ord("A") + i) * 43
            _, q = self.start(c)
            r = self.callback(q["state"], c)
            results.append(r.header("location"))
        self.assertEqual(results[:5], ["/?login=ok"] * 5)
        self.assertEqual(results[5], "/?login=fail&r=rate")


class EventsTest(CentralBase):
    def login(self, c=None, sub=SUB):
        self.central.sub = sub
        c = c or self.srv.client()
        _, q = self.start(c)
        self.assertEqual(self.callback(q["state"], c).header("location"), "/?login=ok")
        return c

    def event(self, body, secret=SECRET, ts=None, n=None, kind="evt", path="/api/auth/events", c=None):
        raw = json.dumps(body, separators=(",", ":")).encode() if isinstance(body, dict) else body
        ts = int(self.srv.clock()) if ts is None else ts
        n = n or b64u(os.urandom(16))
        h = {"Authorization": "AcctSig id=fallpoint, ts=%d, n=%s, sig=%s" % (ts, n, fp.acct_sign(secret, kind, path, ts, n, raw))}
        return (c or self.srv.client()).request("POST", "/api/auth/events", raw_body=raw, origin=False, headers=h)

    def test_delete_removes_user_and_save(self):
        c = self.login()
        c.put("/api/me/save", {"baseVersion": 0, "updatedAt": 5, "save": sample_save()})
        other = self.login(sub="a1_" + "B" * 43)
        r = self.event({"type": "delete", "sub": SUB})
        self.assertEqual((r.status, r.json), (200, {"ok": True}))
        self.assertEqual(self.db("SELECT COUNT(*) FROM users"), [(1,)])
        self.assertEqual(self.db("SELECT COUNT(*) FROM saves"), [(0,)])
        self.assertEqual(c.get("/api/me").status, 401)
        self.assertEqual(other.get("/api/me").status, 200)

    def test_logout_removes_sessions_only(self):
        c1, c2 = self.login(), self.login()
        c1.put("/api/me/save", {"baseVersion": 0, "updatedAt": 5, "save": sample_save()})
        self.assertEqual(self.db("SELECT COUNT(*) FROM sessions"), [(2,)])
        self.assertEqual(self.event({"type": "logout", "sub": SUB}).status, 200)
        self.assertEqual(self.db("SELECT COUNT(*) FROM sessions"), [(0,)])
        self.assertEqual((c1.get("/api/me").status, c2.get("/api/me").status), (401, 401))
        self.assertEqual(self.db("SELECT COUNT(*) FROM users"), [(1,)])
        self.assertEqual(self.db("SELECT COUNT(*) FROM saves"), [(1,)])

    def test_unknown_user_is_200(self):
        self.assertEqual(self.event({"type": "delete", "sub": "a1_" + "Z" * 43}).status, 200)

    def test_bad_signature_401_and_replay_rejected(self):
        self.login()
        for kw in (dict(secret=b"x" * 40), dict(kind="req"), dict(path="/other"), dict(ts=int(self.srv.clock()) - 301)):
            r = self.event({"type": "delete", "sub": SUB}, **kw)
            self.assertEqual((r.status, r.json), (401, {"error": "bad_signature"}), kw)
        self.assertEqual(self.db("SELECT COUNT(*) FROM users"), [(1,)])
        r = self.srv.client().post("/api/auth/events", {"type": "delete", "sub": SUB}, origin=False)
        self.assertEqual(r.status, 401)                    # 서명 없음
        n = b64u(os.urandom(16))
        self.assertEqual(self.event({"type": "logout", "sub": SUB}, n=n).status, 200)
        self.assertEqual(self.event({"type": "logout", "sub": SUB}, n=n).status, 401)

    def test_bad_body(self):
        for body in ({"type": "nuke", "sub": SUB}, {"type": "delete", "sub": "plain"}, {"type": "delete"}, b"not json"):
            self.assertEqual(self.event(body).status, 400, body)

    def test_no_origin_needed_and_no_ip_limit(self):
        c = self.srv.client(ip="10.9.9.3")
        codes = [self.event({"type": "logout", "sub": SUB}, c=c).status for _ in range(40)]
        self.assertEqual(set(codes), {200})

    def test_not_available_in_google_mode(self):
        g = TestServer()
        try:
            r = g.client().post("/api/auth/events", {"type": "delete", "sub": SUB}, origin=False)
            self.assertEqual(r.status, 404)
        finally:
            g.close()


class VectorTest(unittest.TestCase):
    def test_signatures_match_reference_vectors(self):
        here = os.path.dirname(os.path.abspath(__file__))
        with open(os.path.join(here, "fixtures", "acct_vectors.json"), encoding="utf-8") as f:
            v = json.load(f)
        secret = v["secret"].encode()
        for r in v["requests"]:
            self.assertEqual(fp.acct_sign(secret, r["kind"], r["path"], r["ts"], r["n"], r["body"].encode()), r["sig"])
        for r in v["responses"]:
            self.assertEqual(fp.acct_sign_response(secret, r["n"], r["ts"], r["body"].encode()), r["sig"])


class ConfigTest(unittest.TestCase):
    def test_env(self):
        old = dict(os.environ)
        try:
            for k in ("AUTH_MODE", "ACCT_PUBLIC", "ACCT_INTERNAL", "ACCT_CLIENT_ID"):
                os.environ.pop(k, None)
            cfg = fp.config_from_env()
            self.assertEqual((cfg.auth_mode, cfg.acct_public, cfg.acct_internal, cfg.acct_client_id),
                             ("google", PUBLIC, "http://accounts:8081", "fallpoint"))
            os.environ.update(AUTH_MODE="central", ACCT_PUBLIC="http://localhost:8090/", ACCT_CLIENT_ID="fp2")
            cfg = fp.config_from_env()
            self.assertEqual((cfg.auth_mode, cfg.acct_public, cfg.acct_client_id), ("central", "http://localhost:8090", "fp2"))
            os.environ["AUTH_MODE"] = "bogus"
            with self.assertRaises(SystemExit):
                fp.config_from_env()
        finally:
            os.environ.clear()
            os.environ.update(old)

    def test_central_needs_no_google_client_id(self):
        cfg = fp.Config(auth_mode="central")
        fp.ensure_client_id(cfg)            # 종료하지 않는다
        self.assertEqual(cfg.client_id, "")


if __name__ == "__main__":
    unittest.main()
