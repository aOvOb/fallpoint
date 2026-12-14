"""저장 읽기와 쓰기, 버전 번호 동시성, 크기 상한, 계정 사이 격리."""
import json
import threading
import unittest

from support import TestServer, sample_save
from support import KEYS  # noqa: F401
import fallpoint_api


def put(c, base, save=None, at=1000):
    return c.put("/api/me/save", {"baseVersion": base, "updatedAt": at, "save": save or sample_save()})


class SaveApiTest(unittest.TestCase):
    def setUp(self):
        self.srv = TestServer()
        self.c = self.srv.client()
        self.srv.login_ok(self.c)

    def tearDown(self):
        self.srv.close()

    # -- 읽기와 쓰기
    def test_get_before_any_save_is_404_no_save(self):
        r = self.c.get("/api/me/save")
        self.assertEqual((r.status, r.json), (404, {"error": "no_save"}))
        self.assertEqual(self.c.get("/api/me").json["hasSave"], False)

    def test_put_then_get_round_trip_with_korean_and_nested(self):
        s = sample_save(gold=1234, stash=[{"id": "아이템-1", "affixes": [{"id": "a", "value": 1.5}]}])
        r = put(self.c, 0, s, at=1700000000123)
        self.assertEqual((r.status, r.json), (200, {"version": 1, "updatedAt": 1700000000123}))
        g = self.c.get("/api/me/save")
        self.assertEqual(g.status, 200)
        self.assertEqual(g.json, {"version": 1, "updatedAt": 1700000000123, "save": s})
        me = self.c.get("/api/me").json
        self.assertEqual((me["hasSave"], me["saveVersion"]), (True, 1))

    def test_version_increments_on_each_put(self):
        self.assertEqual(put(self.c, 0).json["version"], 1)
        self.assertEqual(put(self.c, 1, sample_save(gold=2)).json["version"], 2)
        self.assertEqual(put(self.c, 2, sample_save(gold=3)).json["version"], 3)
        self.assertEqual(self.c.get("/api/me/save").json["save"]["gold"], 3)

    def test_requires_session(self):
        anon = self.srv.client()
        self.assertEqual(anon.get("/api/me/save").status, 401)
        self.assertEqual(put(anon, 0).status, 401)

    def test_saves_are_separate_per_user(self):
        other = self.srv.client()
        self.srv.login_ok(other, sub="user-2")
        put(self.c, 0, sample_save(gold=111))
        self.assertEqual(other.get("/api/me/save").status, 404)
        self.assertEqual(put(other, 0, sample_save(gold=222)).status, 200)
        self.assertEqual(self.c.get("/api/me/save").json["save"]["gold"], 111)
        self.assertEqual(other.get("/api/me/save").json["save"]["gold"], 222)

    def test_put_needs_origin(self):
        r = self.c.put("/api/me/save", {"baseVersion": 0, "updatedAt": 1, "save": sample_save()}, origin=False)
        self.assertEqual(r.status, 403)
        self.assertEqual(self.c.get("/api/me/save").status, 404)

    # -- 동시성
    def test_stale_base_version_conflicts_and_keeps_server_data(self):
        put(self.c, 0, sample_save(gold=1))
        put(self.c, 1, sample_save(gold=2))
        r = put(self.c, 1, sample_save(gold=999))          # 다른 기기가 이미 2로 올렸다
        self.assertEqual((r.status, r.json), (409, {"error": "conflict", "version": 2}))
        self.assertEqual(self.c.get("/api/me/save").json["save"]["gold"], 2)

    def test_base_ahead_of_server_conflicts(self):
        r = put(self.c, 5)
        self.assertEqual((r.status, r.json), (409, {"error": "conflict", "version": 0}))

    def test_first_put_with_nonzero_base_conflicts_even_without_row(self):
        self.assertEqual(put(self.c, 1).status, 409)

    def test_two_devices_race_only_one_wins(self):
        results = []
        clients = []
        for _ in range(8):
            d = self.srv.client()
            d.jar = dict(self.c.jar)
            clients.append(d)

        def worker(d, n):
            results.append(put(d, 0, sample_save(gold=n)).status)
        threads = [threading.Thread(target=worker, args=(d, i)) for i, d in enumerate(clients)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(sorted(results), [200] + [409] * 7)
        self.assertEqual(self.c.get("/api/me/save").json["version"], 1)

    def test_resolution_flow_get_then_put_with_new_version(self):
        put(self.c, 0, sample_save(gold=1))
        r = put(self.c, 0, sample_save(gold=5))
        self.assertEqual(r.status, 409)
        cur = r.json["version"]
        self.assertEqual(put(self.c, cur, sample_save(gold=5)).json["version"], cur + 1)

    # -- 입력 검사
    def test_bad_bodies_are_400(self):
        bad = [
            {},
            {"baseVersion": "0", "updatedAt": 1, "save": sample_save()},
            {"baseVersion": -1, "updatedAt": 1, "save": sample_save()},
            {"baseVersion": True, "updatedAt": 1, "save": sample_save()},
            {"baseVersion": 0, "updatedAt": -1, "save": sample_save()},
            {"baseVersion": 0, "updatedAt": 1.5, "save": sample_save()},
            {"baseVersion": 0, "updatedAt": 10 ** 15, "save": sample_save()},
            {"baseVersion": 0, "updatedAt": 1, "save": [1, 2]},
            {"baseVersion": 0, "updatedAt": 1, "save": "x"},
            {"baseVersion": 0, "updatedAt": 1, "save": sample_save(version=2)},
            {"baseVersion": 0, "updatedAt": 1, "save": sample_save(version="1")},
            {"baseVersion": 0, "updatedAt": 1, "save": {"gold": 1}},
        ]
        for body in bad:
            r = self.c.put("/api/me/save", body)
            self.assertEqual((r.status, r.json), (400, {"error": "bad_request"}), body)
        self.assertEqual(self.c.get("/api/me/save").status, 404)

    def test_non_json_and_non_object_body_are_400(self):
        for raw in (b"not json", b"[1]", b"\xff\xfe", b"null"):
            r = self.c.request("PUT", "/api/me/save", raw_body=raw)
            self.assertEqual(r.status, 400, raw)

    # -- 크기 상한
    def test_body_at_limit_is_accepted_and_over_is_413(self):
        base = json.dumps({"baseVersion": 0, "updatedAt": 1, "save": {"version": 1, "pad": ""}}).encode()
        room = fallpoint_api.MAX_SAVE_BODY - len(base)
        ok = json.dumps({"baseVersion": 0, "updatedAt": 1, "save": {"version": 1, "pad": "a" * room}}).encode()
        self.assertEqual(len(ok), fallpoint_api.MAX_SAVE_BODY)
        self.assertEqual(self.c.request("PUT", "/api/me/save", raw_body=ok).status, 200)
        big = json.dumps({"baseVersion": 1, "updatedAt": 1, "save": {"version": 1, "pad": "a" * (room + 1)}}).encode()
        r = self.c.request("PUT", "/api/me/save", raw_body=big)
        self.assertEqual((r.status, r.json), (413, {"error": "too_large"}))
        self.assertEqual(self.c.get("/api/me/save").json["version"], 1)     # 거부한 요청은 저장을 바꾸지 않는다

    def test_huge_declared_length_is_413_without_reading(self):
        r = self.c.request("PUT", "/api/me/save", raw_body=b"x" * 200000)
        self.assertEqual(r.status, 413)

    def test_small_limit_applies_to_other_routes(self):
        r = self.c.request("DELETE", "/api/me", raw_body=b"{" + b" " * 5000 + b"}")
        self.assertEqual(r.status, 413)
        self.assertEqual(self.c.get("/api/me").status, 200)

    def test_missing_content_length_is_411(self):
        from support import Client
        import http.client
        conn = http.client.HTTPConnection("127.0.0.1", self.srv.port, timeout=10)
        try:
            cookie = "; ".join("%s=%s" % kv for kv in self.c.jar.items())
            conn.putrequest("PUT", "/api/me/save")
            conn.putheader("Origin", self.srv.origin)
            conn.putheader("Cookie", cookie)
            conn.putheader("Content-Type", "application/json")
            conn.putheader("Transfer-Encoding", "chunked")
            conn.endheaders()
            conn.send(b"2\r\n{}\r\n0\r\n\r\n")
            self.assertEqual(conn.getresponse().status, 411)
        finally:
            conn.close()

    # -- 요청 제한
    def test_save_rate_limit(self):
        self.srv.clock.freeze()
        codes = [put(self.c, 0).status for _ in range(31)]
        self.assertEqual(codes[0], 200)
        self.assertEqual(codes[-1], 429)


if __name__ == "__main__":
    unittest.main()
