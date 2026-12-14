"""로그인 콜백의 실패 사유, 세션 쿠키, 로그아웃, 계정 삭제, 요청 제한, 개발 로그인."""
import hashlib
import re
import unittest
import urllib.parse

from support import CLIENT_ID, KEYS, TestServer, b64u, id_claims, make_jwt, sample_save
import fallpoint_api

K1, K2 = KEYS


def reason(resp):
    """콜백 응답의 Location에서 실패 사유를 꺼낸다. 성공이면 None."""
    assert resp.status == 303, resp.status
    loc = resp.header("location")
    if loc == "/?login=ok":
        return None
    q = urllib.parse.parse_qs(urllib.parse.urlparse(loc).query)
    assert q["login"] == ["fail"], loc
    return q["r"][0]


class AuthTest(unittest.TestCase):
    def setUp(self):
        self.srv = TestServer()
        self.c = self.srv.client()

    def tearDown(self):
        self.srv.close()

    def db(self, sql, args=()):
        with self.srv.app.db.read() as c:
            return [tuple(r) for r in c.execute(sql, args).fetchall()]

    # -- 시작
    def test_start_redirects_to_google_with_expected_params(self):
        r = self.c.get("/api/auth/start")
        self.assertEqual(r.status, 302)
        loc = r.header("location")
        self.assertTrue(loc.startswith("https://accounts.google.com/o/oauth2/v2/auth?"))
        q = {k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlparse(loc).query).items()}
        self.assertEqual(q["client_id"], CLIENT_ID)
        self.assertEqual(q["redirect_uri"], self.srv.origin + "/api/auth/callback")
        self.assertEqual(q["response_type"], "id_token")
        self.assertEqual(q["response_mode"], "form_post")
        self.assertEqual(q["scope"], "openid")
        self.assertEqual(q["nonce"], hashlib.sha256(q["state"].encode()).hexdigest())

    def test_start_sets_fp_login_cookie_equal_to_state(self):
        r = self.c.get("/api/auth/start")
        sc = r.all_headers("set-cookie")
        state = urllib.parse.parse_qs(urllib.parse.urlparse(r.header("location")).query)["state"][0]
        self.assertEqual(sc, ["__Host-fp_login=%s; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=None" % state])

    def test_start_before_login_ready_returns_to_game_without_cookie(self):
        self.srv.cfg.login_ready = False
        r = self.c.get("/api/auth/start")
        self.assertEqual((r.status, r.header("location")), (303, "/?login=fail&r=unavailable"))
        self.assertEqual(r.all_headers("set-cookie"), [])
        self.assertIs(self.c.get("/api/health").json["login"], False)
        self.srv.cfg.login_ready = True
        self.assertIs(self.c.get("/api/health").json["login"], True)

    # -- 성공
    def test_success_sets_fp_session_cookie_and_clears_login_cookie(self):
        r = self.srv.login(self.c)
        self.assertIsNone(reason(r))
        sc = r.all_headers("set-cookie")
        self.assertEqual(sc[0], "__Host-fp_login=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None")
        self.assertTrue(re.fullmatch(r"__Host-fp_s=[A-Za-z0-9_-]{43}; Path=/; Max-Age=15552000; "
                                     r"HttpOnly; Secure; SameSite=Lax", sc[1]), sc[1])
        self.assertEqual(set(self.c.jar), {"__Host-fp_s"})
        self.assertEqual(self.c.get("/api/me").status, 200)

    def test_same_sub_gives_same_user_and_sub_is_not_stored_in_clear(self):
        self.srv.login_ok(self.c, sub="same")
        other = self.srv.client()
        self.srv.login_ok(other, sub="same")
        self.assertEqual(self.c.get("/api/me").json["user"]["id"], other.get("/api/me").json["user"]["id"])
        self.assertEqual(self.db("SELECT COUNT(*) FROM users"), [(1,)])
        self.assertNotIn("same", self.db("SELECT sub_hash FROM users")[0][0])

    def test_session_token_stored_only_as_hash(self):
        self.srv.login_ok(self.c)
        token = self.c.jar["__Host-fp_s"]
        self.assertEqual(self.db("SELECT token_hash FROM sessions"), [(hashlib.sha256(token.encode()).hexdigest(),)])

    # -- 실패 사유
    def test_fail_state_missing_cookie(self):
        r = self.c.get("/api/auth/start")
        self.c.jar.clear()
        self.assertEqual(reason(self.srv.login(self.srv.client())), None)   # 대조군: 정상 흐름
        c2 = self.srv.client()
        self.assertEqual(reason(self.srv.login(c2, state="other")), "state")

    def test_fail_state_without_login_cookie(self):
        r = self.c.get("/api/auth/start")
        state = urllib.parse.parse_qs(urllib.parse.urlparse(r.header("location")).query)["state"][0]
        self.c.jar.clear()
        resp = self.c.request("POST", "/api/auth/callback", origin=False, ctype="application/x-www-form-urlencoded",
                              raw_body=urllib.parse.urlencode({"id_token": "x.y.z", "state": state}).encode())
        self.assertEqual(reason(resp), "state")

    def test_fail_google_error(self):
        r = self.srv.login(self.c, extra_form={"error": "access_denied"})
        self.assertEqual(reason(r), "google")

    def test_fail_wrong_content_type(self):
        self.c.get("/api/auth/start")
        r = self.c.request("POST", "/api/auth/callback", {"id_token": "x"}, origin=False)
        self.assertEqual(reason(r), "state")

    def test_fail_token_garbage_and_alg(self):
        self.assertEqual(reason(self.srv.login(self.srv.client(), token="not-a-jwt")), "token")
        self.assertEqual(reason(self.srv.login(self.srv.client(), token="a.b.c")), "token")
        for alg in ("none", "HS256"):
            c = self.srv.client()
            hdr = {"alg": alg, "kid": K1.kid}
            self.assertEqual(reason(self.srv.login(c, header=hdr)), "token", alg)

    def test_fail_token_bad_signature_unknown_kid_wrong_key(self):
        c = self.srv.client()
        r = c.get("/api/auth/start")
        q = urllib.parse.parse_qs(urllib.parse.urlparse(r.header("location")).query)
        good = make_jwt(K1, id_claims(self.srv.clock(), q["nonce"][0]))
        h, p, s = good.split(".")
        bad_sig = h + "." + p + "." + b64u(b"\x00" * K1.size)
        c2 = self.srv.client()
        self.assertEqual(reason(self.srv.login(c2, token=bad_sig)), "token")
        # 다른 키로 서명(kid는 K1)
        forged = make_jwt(K2, id_claims(self.srv.clock(), "n"), header={"alg": "RS256", "kid": K1.kid})
        self.assertEqual(reason(self.srv.login(self.srv.client(), token=forged)), "token")
        unknown = make_jwt(K1, id_claims(self.srv.clock(), "n"), header={"alg": "RS256", "kid": "nope"})
        self.assertEqual(reason(self.srv.login(self.srv.client(), token=unknown)), "token")

    def test_fail_token_wrong_issuer(self):
        r = self.srv.login(self.c, claims={"iss": "https://evil.example"})
        self.assertEqual(reason(r), "token")

    def test_fail_aud(self):
        self.assertEqual(reason(self.srv.login(self.srv.client(), claims={"aud": "other-client"})), "aud")
        self.assertEqual(reason(self.srv.login(self.srv.client(), claims={"azp": "other-client"})), "aud")

    def test_fail_exp_and_iat(self):
        now = self.srv.clock()
        self.assertEqual(reason(self.srv.login(self.srv.client(), claims={"exp": int(now) - 3600})), "exp")
        self.assertEqual(reason(self.srv.login(self.srv.client(), claims={"iat": int(now) + 3600})), "exp")

    def test_fail_nonce(self):
        r = self.srv.login(self.c, nonce="0" * 64)
        self.assertEqual(reason(r), "nonce")

    def test_fail_does_not_create_session_or_user(self):
        self.srv.login(self.c, claims={"aud": "x"})
        self.assertEqual(self.db("SELECT COUNT(*) FROM users"), [(0,)])
        self.assertEqual(self.db("SELECT COUNT(*) FROM sessions"), [(0,)])
        self.assertEqual(self.c.get("/api/me").status, 401)

    def test_login_state_cannot_be_reused_across_browsers(self):
        a, b = self.srv.client(), self.srv.client()
        ra = a.get("/api/auth/start")
        qa = urllib.parse.parse_qs(urllib.parse.urlparse(ra.header("location")).query)
        b.get("/api/auth/start")
        token = make_jwt(K1, id_claims(self.srv.clock(), qa["nonce"][0]))
        resp = b.request("POST", "/api/auth/callback", origin=False, ctype="application/x-www-form-urlencoded",
                         raw_body=urllib.parse.urlencode({"id_token": token, "state": qa["state"][0]}).encode())
        self.assertEqual(reason(resp), "state")

    # -- 세션
    def test_no_session_is_401_and_bad_cookie_is_401(self):
        r = self.c.get("/api/me")
        self.assertEqual((r.status, r.json), (401, {"error": "no_session"}))
        self.c.jar["__Host-fp_s"] = "x" * 43
        self.assertEqual(self.c.get("/api/me").status, 401)
        self.c.jar["__Host-fp_s"] = "x" * 500
        self.assertEqual(self.c.get("/api/me").status, 401)

    def test_session_expires(self):
        self.srv.login_ok(self.c)
        self.srv.clock.advance(fallpoint_api.SESSION_TTL + 10)
        self.assertEqual(self.c.get("/api/me").status, 401)

    def test_session_refresh_after_one_day(self):
        self.srv.login_ok(self.c)
        self.srv.clock.advance(2 * 86400)
        r = self.c.get("/api/me")
        self.assertEqual(r.status, 200)
        self.assertEqual(len(r.all_headers("set-cookie")), 1)
        self.srv.clock.advance(fallpoint_api.SESSION_TTL - 86400)   # 연장 덕에 아직 살아 있다
        self.assertEqual(self.c.get("/api/me").status, 200)

    def test_logout_deletes_session(self):
        self.srv.login_ok(self.c)
        token = self.c.jar["__Host-fp_s"]
        r = self.c.post("/api/auth/logout")
        self.assertEqual((r.status, r.json), (200, {"ok": True}))
        self.assertIn("Max-Age=0", r.all_headers("set-cookie")[0])
        self.c.jar["__Host-fp_s"] = token        # 쿠키를 다시 써도 서버에서 무효다
        self.assertEqual(self.c.get("/api/me").status, 401)

    def test_logout_without_session_is_401(self):
        self.assertEqual(self.c.post("/api/auth/logout").status, 401)

    # -- 계정 삭제
    def test_delete_account_needs_confirm_and_removes_everything(self):
        self.srv.login_ok(self.c)
        self.c.put("/api/me/save", {"baseVersion": 0, "updatedAt": 5, "save": sample_save()})
        self.assertEqual(self.c.delete("/api/me", {}).status, 400)
        self.assertEqual(self.c.delete("/api/me", {"confirm": "yes"}).status, 400)
        self.assertEqual(self.db("SELECT COUNT(*) FROM users"), [(1,)])
        r = self.c.delete("/api/me", {"confirm": "DELETE"})
        self.assertEqual((r.status, r.json), (200, {"ok": True}))
        for t in ("users", "sessions", "saves"):
            self.assertEqual(self.db("SELECT COUNT(*) FROM " + t), [(0,)], t)
        self.assertEqual(self.c.get("/api/me").status, 401)

    def test_delete_requires_session(self):
        self.assertEqual(self.c.delete("/api/me", {"confirm": "DELETE"}).status, 401)

    # -- 쓰기 요청 보호
    def test_write_needs_exact_origin(self):
        self.srv.login_ok(self.c)
        for origin in (False, "https://evil.example", self.srv.origin + ".evil.example"):
            r = self.c.post("/api/auth/logout", origin=origin)
            self.assertEqual((r.status, r.json), (403, {"error": "forbidden"}), origin)
        self.assertEqual(self.c.get("/api/me").status, 200)

    def test_write_needs_json_content_type_and_length(self):
        self.srv.login_ok(self.c)
        r = self.c.request("POST", "/api/auth/logout", raw_body=b"{}", ctype="text/plain")
        self.assertEqual(r.status, 400)

    # -- 기타
    def test_health_and_unknown_and_method(self):
        r = self.c.get("/api/health")
        self.assertEqual(r.json, {"ok": True, "version": fallpoint_api.VERSION, "login": True})
        self.assertEqual(r.header("cache-control"), "no-store")
        self.assertEqual(self.c.get("/api/nope").status, 404)
        r = self.c.request("POST", "/api/health", {})
        self.assertEqual(r.status, 405)

    def test_auth_rate_limit(self):
        self.srv.clock.freeze()
        c = self.srv.client()
        codes = [c.get("/api/auth/start").status for _ in range(11)]
        self.assertEqual(codes[:10], [302] * 10)
        self.assertEqual(codes[10], 429)

    def test_new_account_rate_limit_per_ip(self):
        c = self.srv.client(ip="10.9.9.9")
        results = []
        for i in range(6):
            self.srv.clock.advance(30)          # 인증 버킷(분당 10)이 비도록 시간을 건너뛴다
            r = self.srv.login(c, sub="u%d" % i)
            results.append(reason(r))
        self.assertEqual(results[:5], [None] * 5)
        self.assertEqual(results[5], "rate")

    def test_pepper_created_once_with_16_or_more_bytes(self):
        p = self.srv.app.pepper
        self.assertGreaterEqual(len(p), 16)
        self.assertEqual(fallpoint_api.load_pepper(self.srv.cfg.data), p)


class DevLoginTest(unittest.TestCase):
    def test_off_in_production(self):
        srv = TestServer(dev=False)
        try:
            c = srv.client()
            r = c.get("/api/dev/login?name=tester")
            self.assertEqual((r.status, r.json), (404, {"error": "not_found"}))
            self.assertEqual(r.all_headers("set-cookie"), [])
            self.assertEqual(c.get("/api/me").status, 401)
        finally:
            srv.close()

    def test_on_in_dev_with_plain_cookie_name(self):
        srv = TestServer(dev=True)
        try:
            c = srv.client()
            r = c.get("/api/dev/login?name=tester")
            self.assertEqual((r.status, r.header("location")), (303, "/?login=ok"))
            sc = r.all_headers("set-cookie")[0]
            self.assertTrue(sc.startswith("fp_s="), sc)
            self.assertNotIn("Secure", sc)
            self.assertEqual(c.get("/api/me").status, 200)
            self.assertEqual(c.get("/api/dev/login?name=../x").status, 400)
        finally:
            srv.close()

    def test_dev_refuses_https_origin(self):
        cfg = fallpoint_api.Config(dev=True, origin="https://fallpoint.example")
        with self.assertRaises(SystemExit):
            fallpoint_api.ensure_dev_safe(cfg)


if __name__ == "__main__":
    unittest.main()
