#!/usr/bin/env python3
"""낙하점 계정 서버. 파이썬 표준 라이브러리와 SQLite만 쓴다.

설계는 docs/ACCOUNT_DESIGN.md와 docs/CENTRAL_AUTH_DESIGN.md를 따른다.
  serve [--dev] [--static <폴더>] [--host H] [--port N]   (`--dev ...`만 써도 serve)
  stats
환경 변수: AUTH_MODE(google 또는 central, 기본 google), PUBLIC_ORIGIN, DATA,
  LOGIN_READY(1이면 로그인을 연다. 설정이 끝난 뒤에 켠다)
  google 모드: GOOGLE_CLIENT_ID(serve 필수, --dev는 없어도 됨). 구글에 직접 로그인한다.
  central 모드: ACCT_PUBLIC, ACCT_INTERNAL, ACCT_CLIENT_ID, 비밀 파일 <DATA>/acct_secret.
    중앙 계정 서비스(accounts)에 로그인을 맡긴다.
"""
import base64
import hashlib
import hmac
import json
import math
import mimetypes
import os
import re
import secrets
import socket
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VERSION = "1.1.0"
DEFAULT_ORIGIN = "https://fallpoint.aovob7.duckdns.org"
ACCT_DEFAULT_PUBLIC = "https://accounts.aovob7.duckdns.org"
ACCT_DEFAULT_INTERNAL = "http://accounts:8081"
HERE = os.path.dirname(os.path.abspath(__file__))

MAX_BODY = 4 * 1024                 # 저장 올리기 말고는 작은 본문만 받는다
MAX_SAVE_BODY = 128 * 1024          # PUT /api/me/save 본문 상한
BODY_LIMITS = {"/api/me/save": MAX_SAVE_BODY}
MAX_CONNS = 64                      # 동시에 처리하는 연결 수. 넘치면 바로 503을 돌려준다
BODY_DEADLINE = 10                  # 본문 전체를 받는 데 주는 시간(초)
DRAIN_MAX = 256 * 1024              # 거부한 요청의 본문을 이만큼까지는 읽어 버린다(연결 재설정 방지)
SOCKET_TIMEOUT = 15

# 요청 제한: 이름 -> (한도, 채우는 데 걸리는 초)
LIMITS = {
    "all": (120, 60),
    "auth": (10, 60),
    "new_account": (5, 86400),
    "save": (30, 60),
}

JANITOR_BUCKET_SEC = 600
JANITOR_DB_SEC = 6 * 3600

SAVE_VERSION = 1                    # 저장 데이터의 version 값(src/save.js)
MAX_TIME_MS = 4000000000000         # updatedAt 상한(밀리초, 2096년쯤)


class ApiError(Exception):
    """JSON 오류 응답으로 바뀌는 예외. 코드는 docs/ACCOUNT_DESIGN.md 4장을 따른다."""

    def __init__(self, status, code, headers=(), extra=None):
        Exception.__init__(self, code)
        self.status = status
        self.code = code
        self.headers = list(headers)
        self.extra = extra or {}


def rate_limited(retry_after):
    return ApiError(429, "rate_limited", [("Retry-After", str(retry_after))])


# ---------------------------------------------------------------- 설정

class Config:
    def __init__(self, **kw):
        self.client_id = ""
        self.origin = DEFAULT_ORIGIN
        self.data = "/data"
        self.login_ready = False        # 구글 콘솔 설정 전에는 /api/auth/start 가 게임으로 되돌려 보낸다
        self.auth_mode = "google"       # google: 구글에 직접, central: 중앙 계정 서비스(accounts)에 맡김
        self.acct_public = ACCT_DEFAULT_PUBLIC
        self.acct_internal = ACCT_DEFAULT_INTERNAL
        self.acct_client_id = "fallpoint"
        self.acct_secret_path = None    # 없으면 <data>/acct_secret
        self.dev = False
        self.static = None
        self.host = "0.0.0.0"
        self.port = 8080
        for k, v in kw.items():
            if not hasattr(self, k):
                raise TypeError("알 수 없는 설정: " + k)
            setattr(self, k, v)

    @property
    def central(self):
        return self.auth_mode == "central"

    @property
    def acct_secret_file(self):
        return self.acct_secret_path or os.path.join(self.data, "acct_secret")

    @property
    def session_cookie(self):
        return ("" if self.dev else "__Host-") + "fp_s"

    @property
    def login_cookie(self):
        return ("" if self.dev else "__Host-") + "fp_login"


def config_from_env(dev=False, static=None, host=None, port=None):
    env = os.environ
    cfg = Config(dev=dev, static=static)
    cfg.client_id = env.get("GOOGLE_CLIENT_ID", "")
    cfg.login_ready = env.get("LOGIN_READY", "") in ("1", "true")
    cfg.auth_mode = env.get("AUTH_MODE", "google") or "google"
    if cfg.auth_mode not in ("google", "central"):
        sys.exit("AUTH_MODE 는 google 또는 central 이어야 합니다.")
    cfg.acct_public = env.get("ACCT_PUBLIC", cfg.acct_public).rstrip("/")
    cfg.acct_internal = env.get("ACCT_INTERNAL", cfg.acct_internal).rstrip("/")
    cfg.acct_client_id = env.get("ACCT_CLIENT_ID", cfg.acct_client_id)
    if port:
        cfg.port = port
    if host:
        cfg.host = host
    elif dev:
        cfg.host = "127.0.0.1"           # 개발용 로그인은 기본으로 이 컴퓨터에서만 닿는다
    if dev:
        cfg.origin = "http://localhost:%d" % cfg.port
        cfg.data = os.path.join(HERE, ".devdata")
    cfg.origin = env.get("PUBLIC_ORIGIN", cfg.origin).rstrip("/")
    cfg.data = env.get("DATA", cfg.data)
    return cfg


# ---------------------------------------------------------------- DB

SCHEMA_V1 = """
CREATE TABLE users (
  id           INTEGER PRIMARY KEY,
  sub_hash     TEXT    NOT NULL UNIQUE,
  created_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE TABLE sessions (
  token_hash   TEXT    PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE saves (
  user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  received_at INTEGER NOT NULL,
  json        TEXT    NOT NULL
);
"""

MIGRATIONS = [SCHEMA_V1]   # 인덱스 i는 user_version i -> i+1로 올리는 스크립트


class Db:
    """연결 하나를 Lock으로 감싼다. 동시 사용자가 적어서 이것으로 충분하다."""

    def __init__(self, path):
        self.path = path
        self.lock = threading.Lock()
        self.conn = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.conn.row_factory = sqlite3.Row
        c = self.conn
        c.execute("PRAGMA journal_mode=WAL")
        c.execute("PRAGMA foreign_keys=ON")
        c.execute("PRAGMA busy_timeout=3000")
        self.migrate()

    def migrate(self):
        c = self.conn
        ver = c.execute("PRAGMA user_version").fetchone()[0]
        for i in range(ver, len(MIGRATIONS)):
            try:
                # 단계 하나가 통째로 한 트랜잭션이다. 중간에 실패하면 되돌린다.
                c.executescript("BEGIN IMMEDIATE;\n" + MIGRATIONS[i] + "\nPRAGMA user_version=%d;\nCOMMIT;" % (i + 1))
            except Exception:
                if c.in_transaction:
                    c.execute("ROLLBACK")
                raise

    @property
    def version(self):
        return self.conn.execute("PRAGMA user_version").fetchone()[0]

    @contextmanager
    def tx(self):
        with self.lock:
            c = self.conn
            c.execute("BEGIN IMMEDIATE")
            try:
                yield c
            except BaseException:
                c.execute("ROLLBACK")
                raise
            else:
                c.execute("COMMIT")

    @contextmanager
    def read(self):
        with self.lock:
            yield self.conn

    def close(self):
        with self.lock:
            self.conn.close()


# ---------------------------------------------------------------- 요청 제한

class Buckets:
    """메모리 토큰 버킷. IP는 메모리에만 두고 디스크에 남기지 않는다."""

    def __init__(self, clock):
        self.clock = clock
        self.lock = threading.Lock()
        self.items = {}

    def take(self, key, capacity, per, cost=1):
        """성공하면 0, 모자라면 기다릴 초(올림)를 돌려준다."""
        rate = capacity / float(per)
        now = self.clock()
        with self.lock:
            tokens, last = capacity, now
            if key in self.items:
                tokens, last = self.items[key][:2]
            tokens = min(capacity, tokens + max(0.0, now - last) * rate)
            if tokens >= cost:
                self.items[key] = (tokens - cost, now, capacity, rate)
                return 0
            self.items[key] = (tokens, now, capacity, rate)
            return max(1, int(math.ceil((cost - tokens) / rate)))

    def purge(self):
        """가득 찬(= 새 버킷과 같은) 항목을 지운다."""
        now = self.clock()
        with self.lock:
            for k in [k for k, (t, last, cap, rate) in self.items.items()
                      if t + max(0.0, now - last) * rate >= cap]:
                del self.items[k]


# ---------------------------------------------------------------- 앱

class App:
    def __init__(self, cfg, clock=time.time, jwks_fetch=None, acct_post=None):
        self.cfg = cfg
        self.clock = clock
        os.makedirs(cfg.data, exist_ok=True)
        self.db = Db(os.path.join(cfg.data, "fallpoint.db"))
        self.pepper = load_pepper(cfg.data)
        self.jwks = JwksCache(jwks_fetch or fetch_jwks_http, lambda: self.clock())
        self.acct_post = acct_post or acct_http_post     # 시험에서는 가짜 중앙을 꽂는다
        self.acct_seen = {}                              # 중앙 사건의 n(재전송 거부용)
        self.acct_lock = threading.Lock()
        self.buckets = Buckets(lambda: self.clock())
        self.stop_event = threading.Event()
        self.janitor = None

    def now(self):
        return int(self.clock())

    def limit(self, key, name, cost=1):
        cap, per = LIMITS[name]
        wait = self.buckets.take((name, key), cap, per, cost)
        if wait:
            raise rate_limited(wait)

    def cleanup(self):
        """만료된 세션을 지운다."""
        with self.db.tx() as c:
            c.execute("DELETE FROM sessions WHERE expires_at < ?", (self.now(),))

    def start_janitor(self):
        def loop():
            last_db = self.clock()
            while not self.stop_event.wait(JANITOR_BUCKET_SEC):
                self.buckets.purge()
                if self.clock() - last_db >= JANITOR_DB_SEC:
                    last_db = self.clock()
                    try:
                        self.cleanup()
                    except Exception as e:
                        log_error(e, "cleanup")
        self.cleanup()
        self.janitor = threading.Thread(target=loop, name="janitor", daemon=True)
        self.janitor.start()

    def close(self):
        self.stop_event.set()
        self.db.close()


_UINT = re.compile(r"[0-9]+")


def is_uint(s, max_len=9):
    """ASCII 숫자만 있는 짧은 문자열인지. str.isdigit()는 유니코드 숫자도 통과시켜 int()에서 ValueError가 난다."""
    return isinstance(s, str) and len(s) <= max_len and _UINT.fullmatch(s) is not None


def log_error(exc, path):
    """오류 종류와 경로만 남긴다. 토큰, 쿠키, sub, IP는 쓰지 않는다."""
    sys.stderr.write("error %s %s\n" % (type(exc).__name__, path))
    sys.stderr.flush()


# ---------------------------------------------------------------- 요청과 응답

class Req:
    def __init__(self, app, method, path, query, headers, ip):
        self.app = app
        self.method = method
        self.path = path
        self.query = query
        self.headers = headers
        self.ip = ip
        self.body = b""
        self.ctype = ""
        self.cookies = parse_cookies(headers.get("Cookie", ""))
        self.user = None
        self.extra_headers = []   # 세션 연장 등으로 응답에 덧붙일 헤더

    def json(self):
        try:
            obj = json.loads(self.body.decode("utf-8"))
        except (ValueError, UnicodeDecodeError, RecursionError):
            raise ApiError(400, "bad_request")
        if not isinstance(obj, dict):
            raise ApiError(400, "bad_request")
        return obj


class Resp:
    def __init__(self, status=200, obj=None, headers=(), location=None, raw=None, ctype=None):
        self.status = status
        self.obj = obj
        self.headers = list(headers)
        self.location = location
        self.raw = raw          # 정적 파일 본문(bytes)
        self.ctype = ctype


def parse_cookies(header):
    out = {}
    for part in header.split(";"):
        k, sep, v = part.strip().partition("=")
        if sep and k and k not in out:
            out[k] = v
    return out


def make_cookie(cfg, name, value, max_age, samesite):
    s = "%s=%s; Path=/; Max-Age=%d; HttpOnly" % (name, value, max_age)
    if not cfg.dev:
        s += "; Secure"
    if samesite:
        s += "; SameSite=" + samesite
    return ("Set-Cookie", s)


# 라우트: 경로 -> 메서드 -> (함수, 로그인 방식). 로그인 방식은 none, required.
ROUTES = {}
FORM_POST_PATHS = set()   # Origin 검사 대신 다른 보호를 쓰는 경로(구글 콜백)
SIGNED_PATHS = set()      # Origin 검사와 IP 제한 대신 서명을 쓰는 경로(중앙이 보내는 사건)


def route(method, path, login="none", form_post=False, signed=False):
    def deco(fn):
        ROUTES.setdefault(path, {})[method] = (fn, login)
        if form_post:
            FORM_POST_PATHS.add(path)
        if signed:
            SIGNED_PATHS.add(path)
        return fn
    return deco


@route("GET", "/api/health")
def h_health(app, req):
    return Resp(200, {"ok": True, "version": VERSION, "login": login_available(app)})


WRITE_METHODS = ("POST", "PUT", "DELETE")
STATIC_TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
                ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
                ".png": "image/png", ".webmanifest": "application/manifest+json"}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    timeout = SOCKET_TIMEOUT
    server_version = "fp-api"
    sys_version = ""

    def log_message(self, fmt, *args):
        pass

    def do_GET(self):
        self.dispatch("GET")

    def do_POST(self):
        self.dispatch("POST")

    def do_PUT(self):
        self.dispatch("PUT")

    def do_DELETE(self):
        self.dispatch("DELETE")

    def do_OPTIONS(self):
        self.dispatch("OPTIONS")

    do_HEAD = do_GET

    def client_ip(self):
        ip = self.headers.get("X-Real-IP", "").strip()[:64]
        return ip or self.client_address[0]

    def send_resp(self, resp):
        self.send_response(resp.status)
        if resp.location is not None:
            self.send_header("Location", resp.location)
            body = b""
        elif resp.raw is not None:
            self.send_header("Content-Type", resp.ctype)
            body = resp.raw
        else:
            self.send_header("Content-Type", "application/json; charset=utf-8")
            body = json.dumps(resp.obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        for k, v in resp.headers:
            self.send_header(k, v)
        self.end_headers()
        if body and self.command != "HEAD":
            self.wfile.write(body)

    def drain(self):
        """읽지 않은 본문을 조금만 읽어 버린다. 안 그러면 응답 전에 연결이 재설정될 수 있다."""
        cl = self.headers.get("Content-Length", "")
        if is_uint(cl) and 0 < int(cl) <= DRAIN_MAX and not getattr(self, "body_read", False):
            try:
                self.rfile.read(int(cl))
            except OSError:
                pass

    def dispatch(self, method):
        self.body_read = False
        app = self.server.app
        path = self.path.partition("?")[0]
        try:
            try:
                resp = self.process(app, method)
            except ApiError as e:
                if method in WRITE_METHODS:
                    self.drain()
                if path in FORM_POST_PATHS and e.code == "rate_limited":
                    resp = Resp(303, headers=[], location="/?login=fail&r=rate")
                else:
                    obj = {"error": e.code}
                    obj.update(e.extra)
                    resp = Resp(e.status, obj, e.headers)
            self.send_resp(resp)
        except OSError as e:
            # 연결 끊김, 시간 초과. 응답할 상대가 없다.
            if not isinstance(e, (ConnectionError, TimeoutError)):
                log_error(e, path)
        except Exception as e:      # 나머지는 500으로 응답한다
            log_error(e, path)
            try:
                self.send_resp(Resp(500, {"error": "server_error"}))
            except OSError:
                pass

    def process(self, app, method):
        path, _, qs = self.path.partition("?")
        try:
            query = {k: v[0] for k, v in urllib.parse.parse_qs(qs, keep_blank_values=True, max_num_fields=20).items()}
        except ValueError:          # 필드가 너무 많은 질의
            raise ApiError(400, "bad_request")
        req = Req(app, method, path, query, self.headers, self.client_ip())

        if not path.startswith("/api/"):
            return self.serve_static(app, method, path)

        if path not in SIGNED_PATHS:
            app.limit(req.ip, "all")
            if path.startswith("/api/auth/"):
                app.limit(req.ip, "auth")

        if method in WRITE_METHODS:
            self.read_body(app, req, path)

        methods = ROUTES.get(path)
        if methods is None:
            raise ApiError(404, "not_found")
        entry = methods.get(method)
        if entry is None:
            raise ApiError(405, "method_not_allowed", [("Allow", ", ".join(sorted(methods)))])
        fn, login = entry
        if login == "required":
            req.user = find_session_user(app, req)
            if req.user is None:
                raise ApiError(401, "no_session")
        resp = fn(app, req)
        resp.headers.extend(req.extra_headers)
        return resp

    def read_body(self, app, req, path):
        form_post = path in FORM_POST_PATHS
        if not form_post and path not in SIGNED_PATHS and self.headers.get("Origin") != app.cfg.origin:
            raise ApiError(403, "forbidden")
        if self.headers.get("Transfer-Encoding") is not None:
            raise ApiError(411, "length_required")
        cl = self.headers.get("Content-Length")
        if cl is None:
            raise ApiError(411, "length_required")
        if not is_uint(cl):
            raise ApiError(400, "bad_request")
        n = int(cl)
        if n > BODY_LIMITS.get(path, MAX_BODY):
            raise ApiError(413, "too_large")
        ctype = self.headers.get("Content-Type", "").split(";")[0].strip().lower()
        if not form_post and n > 0 and ctype != "application/json":
            raise ApiError(400, "bad_request")
        data = self.read_exact(n) if n else b""
        self.body_read = True
        if len(data) != n:
            raise ApiError(400, "bad_request")
        req.body = data
        req.ctype = ctype

    def read_exact(self, n):
        """본문 n바이트를 BODY_DEADLINE초 안에 받는다. 한 번의 recv가 아니라 요청 전체에 마감을 건다."""
        end = time.monotonic() + BODY_DEADLINE
        parts, got = [], 0
        try:
            while got < n:
                left = end - time.monotonic()
                if left <= 0:
                    raise TimeoutError("body deadline")
                self.connection.settimeout(left)
                chunk = self.rfile.read1(min(n - got, 8192))
                if not chunk:
                    break
                parts.append(chunk)
                got += len(chunk)
        except TimeoutError:
            self.body_read = True       # 느린 상대의 나머지를 더 읽지 않는다
            raise ApiError(408, "request_timeout")
        finally:
            self.connection.settimeout(SOCKET_TIMEOUT)
        return b"".join(parts)

    def serve_static(self, app, method, path):
        """개발용: --static 폴더를 같은 출처로 내보낸다. 운영에서는 Caddy가 한다."""
        root = app.cfg.static
        if root is None or method not in ("GET", "HEAD"):
            raise ApiError(404, "not_found")
        rel = urllib.parse.unquote(path).lstrip("/")
        if rel == "" or rel.endswith("/"):
            rel += "index.html"
        full = os.path.realpath(os.path.join(root, rel))
        base = os.path.realpath(root)
        if os.path.commonpath([full, base]) != base or not os.path.isfile(full):
            raise ApiError(404, "not_found")
        ext = os.path.splitext(full)[1].lower()
        ctype = STATIC_TYPES.get(ext) or mimetypes.guess_type(full)[0] or "application/octet-stream"
        with open(full, "rb") as f:
            data = f.read()
        return Resp(200, raw=data, ctype=ctype, headers=[("Cache-Control", "no-cache")])


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, addr, app):
        self.app = app
        self.slots = threading.BoundedSemaphore(MAX_CONNS)
        ThreadingHTTPServer.__init__(self, addr, Handler)

    def process_request(self, request, client_address):
        # 동시 연결이 상한이면 스레드를 만들지 않고 바로 503을 돌려준다
        if not self.slots.acquire(blocking=False):
            try:
                request.settimeout(0.3)
                request.sendall(b"HTTP/1.0 503 Service Unavailable\r\nConnection: close\r\n"
                                b"Content-Length: 0\r\n\r\n")
                request.shutdown(socket.SHUT_WR)
                request.recv(4096)
            except OSError:
                pass
            self.shutdown_request(request)
            return
        try:
            ThreadingHTTPServer.process_request(self, request, client_address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            ThreadingHTTPServer.process_request_thread(self, request, client_address)
        finally:
            self.slots.release()


def make_server(app, host=None, port=None):
    return Server((host if host is not None else app.cfg.host,
                   app.cfg.port if port is None else port), app)


# ---------------------------------------------------------------- 로그인: ID 토큰 검증

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs"
GOOGLE_ISSUERS = ("https://accounts.google.com", "accounts.google.com")
# DigestInfo(SHA-256) 접두 DER. RFC 8017 9.2의 EMSA-PKCS1-v1_5 기대값에 쓴다.
SHA256_DIGESTINFO = bytes.fromhex("3031300d060960864801650304020105000420")
MIN_KEY_BITS = 2048
JWKS_RETRY_SEC = 300          # 키를 못 찾았을 때 다시 받는 최소 간격
JWKS_RETRY_EMPTY_SEC = 30     # 키가 하나도 없을 때의 최소 간격
JWKS_DEFAULT_MAX_AGE = 3600
JWKS_MAX_AGE_RANGE = (60, 86400)
EXP_LEEWAY = 60
IAT_LEEWAY = 300
TOKEN_MAX_LEN = 8192

SESSION_TTL = 180 * 86400
SESSION_REFRESH_AFTER = 86400
LOGIN_COOKIE_TTL = 600

B64URL_CHARS = frozenset("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_")


class TokenError(Exception):
    """로그인 실패 사유 코드(state, token, aud, exp, nonce)를 담는다."""

    def __init__(self, code):
        Exception.__init__(self, code)
        self.code = code


def sha256_hex(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def b64url_decode(text):
    if not isinstance(text, str) or any(ch not in B64URL_CHARS for ch in text):
        raise ValueError("base64url 아님")
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def rsa_verify_pkcs1_sha256(n, e, message, signature):
    """RFC 8017 8.2.2 방식. 서명을 풀어 기대 인코딩과 통째로 비교한다.
    패딩을 해석하지 않으므로 패딩 파싱 오류에서 오는 서명 위조가 생기지 않는다."""
    k = (n.bit_length() + 7) // 8
    if len(signature) != k:
        return False
    s = int.from_bytes(signature, "big")
    if s >= n:
        return False
    em = pow(s, e, n).to_bytes(k, "big")
    t = SHA256_DIGESTINFO + hashlib.sha256(message).digest()
    if k < len(t) + 11:
        return False
    expected = b"\x00\x01" + b"\xff" * (k - len(t) - 3) + b"\x00" + t
    return hmac.compare_digest(em, expected)


def parse_max_age(cache_control):
    """Cache-Control 값에서 max-age(초)를 꺼낸다. 없으면 None."""
    for part in (cache_control or "").split(","):
        k, _, v = part.strip().partition("=")
        if k.lower() == "max-age" and is_uint(v.strip(), 12):
            return int(v.strip())
    return None


def parse_jwks(doc):
    """JWKS 문서에서 {kid: (n, e)}를 만든다. RSA가 아닌 키와 깨진 항목은 건너뛴다."""
    keys = {}
    items = doc.get("keys") if isinstance(doc, dict) else None
    if not isinstance(items, list):
        raise ValueError("keys 없음")
    for k in items[:20]:
        try:
            if k.get("kty") != "RSA" or not isinstance(k.get("kid"), str):
                continue
            keys[k["kid"]] = (int.from_bytes(b64url_decode(k["n"]), "big"),
                              int.from_bytes(b64url_decode(k["e"]), "big"))
        except (AttributeError, KeyError, ValueError):
            continue
    return keys


def fetch_jwks_http():
    """구글 JWKS를 받는다. (문서, max-age 또는 None)을 돌려준다."""
    req = urllib.request.Request(GOOGLE_JWKS_URL, headers={"User-Agent": "fallpoint-api"})
    with urllib.request.urlopen(req, timeout=5) as r:
        data = r.read(200001)
        if len(data) > 200000:
            raise ValueError("JWKS가 너무 큼")
        return json.loads(data.decode("utf-8")), parse_max_age(r.headers.get("Cache-Control"))


class JwksCache:
    """kid로 공개키를 찾는다. 캐시 수명은 Cache-Control max-age를 따른다.
    키가 없거나 수명이 끝났을 때만 다시 받고, 그것도 5분에 한 번으로 제한한다.
    받기에 실패하면 남아 있는 옛 키를 그대로 쓴다."""

    def __init__(self, fetch, clock):
        self.fetch = fetch
        self.clock = clock
        self.lock = threading.Lock()
        self.keys = {}
        self.expires = 0.0
        self.last_attempt = None

    def get(self, kid):
        now = self.clock()
        with self.lock:
            if kid in self.keys and now < self.expires:
                return self.keys[kid]
            wait = JWKS_RETRY_SEC if self.keys else JWKS_RETRY_EMPTY_SEC
            if self.last_attempt is None or now - self.last_attempt >= wait:
                self.last_attempt = now
                try:
                    doc, max_age = self.fetch()
                    keys = parse_jwks(doc)
                except Exception as e:
                    log_error(e, "jwks")
                else:
                    lo, hi = JWKS_MAX_AGE_RANGE
                    age = JWKS_DEFAULT_MAX_AGE if max_age is None else min(hi, max(lo, max_age))
                    self.keys = keys
                    self.expires = now + age
            return self.keys.get(kid)


def is_number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def verify_id_token(app, token, nonce):
    """ID 토큰을 검증하고 sub를 돌려준다. 실패하면 TokenError(사유 코드)."""
    if not isinstance(token, str) or len(token) > TOKEN_MAX_LEN:
        raise TokenError("token")
    parts = token.split(".")
    if len(parts) != 3:
        raise TokenError("token")
    try:
        header = json.loads(b64url_decode(parts[0]).decode("utf-8"))
        payload = json.loads(b64url_decode(parts[1]).decode("utf-8"))
        signature = b64url_decode(parts[2])
    except (ValueError, UnicodeDecodeError):
        raise TokenError("token")
    if not isinstance(header, dict) or not isinstance(payload, dict):
        raise TokenError("token")
    # alg는 토큰이 아니라 우리가 정한다. none, HS256 등은 여기서 거부된다.
    if header.get("alg") != "RS256":
        raise TokenError("token")
    kid = header.get("kid")
    if not isinstance(kid, str) or not kid:
        raise TokenError("token")
    key = app.jwks.get(kid)
    if key is None:
        raise TokenError("token")
    n, e = key
    if n.bit_length() < MIN_KEY_BITS or not (3 <= e < 2 ** 32) or e % 2 == 0:
        raise TokenError("token")
    signing_input = (parts[0] + "." + parts[1]).encode("ascii")
    if not rsa_verify_pkcs1_sha256(n, e, signing_input, signature):
        raise TokenError("token")

    # 서명이 맞은 뒤에 클레임을 본다.
    if payload.get("iss") not in GOOGLE_ISSUERS:
        raise TokenError("token")
    client_id = app.cfg.client_id
    aud, azp = payload.get("aud"), payload.get("azp")
    if isinstance(aud, list):
        if client_id not in aud or azp != client_id:
            raise TokenError("aud")
    elif aud != client_id:
        raise TokenError("aud")
    if azp is not None and azp != client_id:
        raise TokenError("aud")
    exp, iat = payload.get("exp"), payload.get("iat")
    if not is_number(exp) or not is_number(iat):
        raise TokenError("token")
    now = app.clock()
    if not exp > now - EXP_LEEWAY or not iat < now + IAT_LEEWAY:
        raise TokenError("exp")
    tn = payload.get("nonce")
    if not isinstance(tn, str) or not hmac.compare_digest(tn.encode("utf-8"), nonce.encode("utf-8")):
        raise TokenError("nonce")
    sub = payload.get("sub")
    if not isinstance(sub, str) or not sub or len(sub) > 255:
        raise TokenError("token")
    return sub


# ---------------------------------------------------------------- 중앙 계정 서비스 클라이언트
# accounts 레포 client/acct_client.py 의 복사본이다(함수 이름만 acct_ 접두로 바꿈). 서명 규칙은
# server/tests/fixtures/acct_vectors.json 으로 확인한다. 고치려면 원본을 먼저 고친다.

ACCT_SKEW = 300                       # 서명 시각 허용 차이(초)
ACCT_B64 = re.compile(r"[A-Za-z0-9_-]+")
ACCT_AUTH = re.compile(r"AcctSig id=([a-z0-9-]{2,32}), ts=([0-9]{1,12}), n=([A-Za-z0-9_-]{16,64}), sig=([A-Za-z0-9_-]{43})")
ACCT_RES = re.compile(r"ts=([0-9]{1,12}), sig=([A-Za-z0-9_-]{43})")


class AcctError(Exception):
    def __init__(self, reason):
        Exception.__init__(self, reason)
        self.reason = reason


def acct_b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def acct_hex(body):
    return hashlib.sha256(body).hexdigest()


def acct_sign(secret, kind, path, ts, n, body):
    """b64url(HMAC-SHA256(비밀, kind \\n 경로 \\n ts \\n n \\n sha256hex(본문)))"""
    msg = "\n".join((kind, path, str(ts), n, acct_hex(body))).encode("utf-8")
    return acct_b64(hmac.new(secret, msg, hashlib.sha256).digest())


def acct_sign_response(secret, n, ts, body):
    msg = "\n".join(("res", n, str(ts), acct_hex(body))).encode("utf-8")
    return acct_b64(hmac.new(secret, msg, hashlib.sha256).digest())


def acct_begin(public, client_id, redirect_uri, switch=False, rand=secrets.token_urlsafe):
    """state와 verifier를 만들고 중앙 authorize 주소를 돌려준다. 쿠키 값은 state.verifier다."""
    state, verifier = rand(32), rand(32)
    q = {"client_id": client_id, "redirect_uri": redirect_uri, "response_type": "code", "state": state,
         "code_challenge": acct_b64(hashlib.sha256(verifier.encode("ascii")).digest()),
         "code_challenge_method": "S256"}
    if switch:
        q["prompt"] = "login"
    return public.rstrip("/") + "/authorize?" + urllib.parse.urlencode(q), state + "." + verifier


def acct_finish(query, cookie):
    """콜백의 질의(dict)와 로그인 쿠키 값을 검사한다. (code, verifier)를 돌려준다."""
    state, _, verifier = (cookie or "").partition(".")
    got = query.get("state", "")
    if (not state or not verifier or not ACCT_B64.fullmatch(state) or not ACCT_B64.fullmatch(verifier)
            or not got or not hmac.compare_digest(state.encode("utf-8"), got.encode("utf-8"))):
        raise AcctError("state")
    if "error" in query:
        raise AcctError("unavailable" if query["error"] == "temporarily_unavailable" else "denied")
    code = query.get("code", "")
    if not ACCT_B64.fullmatch(code) or len(code) > 128:
        raise AcctError("invalid")
    return code, verifier


def acct_http_post(url, headers, body, timeout=5):
    """(상태 코드, 응답 헤더 dict(소문자 이름), 본문)을 돌려준다. 연결 실패는 예외."""
    req = urllib.request.Request(url, data=body, method="POST", headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, {k.lower(): v for k, v in r.getheaders()}, r.read(65537)
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): v for k, v in e.headers.items()}, e.read(65537)


def acct_exchange(internal, client_id, secret, redirect_uri, code, verifier, post=acct_http_post, now=time.time,
             rand=secrets.token_bytes):
    """코드를 내부 주소로 보내 사용자 식별자를 받는다. 응답 서명까지 검사한다."""
    path = "/token"
    body = json.dumps({"code": code, "redirect_uri": redirect_uri, "code_verifier": verifier},
                      separators=(",", ":")).encode("utf-8")
    ts, n = int(now()), acct_b64(rand(16))
    headers = {"Content-Type": "application/json",
               "Authorization": "AcctSig id=%s, ts=%d, n=%s, sig=%s" % (client_id, ts, n, acct_sign(secret, "req", path, ts, n, body))}
    try:
        status, rh, data = post(internal.rstrip("/") + path, headers, body)
    except Exception:
        raise AcctError("exchange")
    if status == 400:
        raise AcctError("invalid")
    if status != 200:
        raise AcctError("exchange")
    m = ACCT_RES.fullmatch(rh.get("x-acct-sig", ""))
    if not m or abs(int(now()) - int(m.group(1))) > ACCT_SKEW:
        raise AcctError("exchange")
    if not hmac.compare_digest(acct_sign_response(secret, n, int(m.group(1)), data).encode("ascii"), m.group(2).encode("ascii")):
        raise AcctError("exchange")
    try:
        out = json.loads(data.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        raise AcctError("exchange")
    if not isinstance(out, dict) or not isinstance(out.get("sub"), str) or not out["sub"]:
        raise AcctError("exchange")
    return out


def acct_verify_event(secret, client_id, headers, path, body, seen, now=time.time):
    """중앙이 보낸 사건의 서명, 시각, 재전송을 검사하고 JSON(dict)을 돌려준다. 실패하면 AcctError("exchange").
    seen은 {n: 만료 시각}인 dict로, 호출하는 쪽이 계속 들고 있는다."""
    m = ACCT_AUTH.fullmatch(headers.get("Authorization", ""))
    t = now()
    if not m or m.group(1) != client_id or abs(t - int(m.group(2))) > ACCT_SKEW:
        raise AcctError("exchange")
    good = acct_sign(secret, "evt", path, int(m.group(2)), m.group(3), body)
    if not hmac.compare_digest(good.encode("ascii"), m.group(4).encode("ascii")):
        raise AcctError("exchange")
    for k in [k for k, exp in seen.items() if exp <= t]:
        del seen[k]
    if m.group(3) in seen or len(seen) > 10000:
        raise AcctError("exchange")
    seen[m.group(3)] = t + 600
    try:
        out = json.loads(body.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        raise AcctError("invalid")
    if not isinstance(out, dict):
        raise AcctError("invalid")
    return out


# ---------------------------------------------------------------- 로그인: 세션과 라우트

def load_pepper(data_dir):
    """data/pepper를 읽는다. 없으면 무작위 32바이트로 만든다. 백업 대상이다."""
    path = os.path.join(data_dir, "pepper")
    try:
        with open(path, "rb") as f:
            pepper = f.read()
        if len(pepper) >= 16:
            return pepper
        raise RuntimeError("pepper 파일이 너무 짧음: " + path)
    except FileNotFoundError:
        pass
    pepper = secrets.token_bytes(32)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(pepper)
    return pepper


def login_cookie_header(cfg, value, max_age):
    # google 모드: 구글 콜백은 다른 사이트에서 오는 POST라 SameSite=None이어야 쿠키가 같이 온다.
    # central 모드: 콜백이 GET 이동이라 Lax면 된다(Strict는 이동 때 빠진다).
    # 개발 모드(http)는 Secure를 못 쓰므로 google 모드의 속성을 생략한다.
    if cfg.central:
        return make_cookie(cfg, cfg.login_cookie, value, max_age, "Lax")
    return make_cookie(cfg, cfg.login_cookie, value, max_age, None if cfg.dev else "None")


def read_acct_secret(cfg):
    """중앙과 나눠 가진 비밀(<data>/acct_secret). 없거나 짧으면 None. 요청마다 읽어서 회전해도 다시 시작이 필요 없다."""
    try:
        with open(cfg.acct_secret_file, "rb") as f:
            data = f.read().strip()
    except OSError:
        return None
    return data if len(data) >= 16 else None


def login_available(app):
    """로그인 단추를 열어도 되는지. central 모드는 비밀 파일이 있어야 한다."""
    cfg = app.cfg
    return bool(cfg.login_ready) and (not cfg.central or read_acct_secret(cfg) is not None)


def session_cookie_header(cfg, value, max_age):
    return make_cookie(cfg, cfg.session_cookie, value, max_age, "Lax")


def find_session_user(app, req):
    """세션 쿠키로 사용자를 찾는다. 하루 넘게 지났으면 만료를 늘리고 쿠키를 새로 내린다."""
    token = req.cookies.get(app.cfg.session_cookie)
    if not token or len(token) > 128:
        return None
    th = sha256_hex(token)
    now = app.now()
    with app.db.read() as c:
        row = c.execute(
            "SELECT u.id, u.created_at, s.last_used_at, s.expires_at"
            " FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?", (th,)).fetchone()
    if row is None or row["expires_at"] <= now:
        return None
    user = dict(row)
    user["session_hash"] = th
    if now - row["last_used_at"] > SESSION_REFRESH_AFTER:
        with app.db.tx() as c:
            c.execute("UPDATE sessions SET last_used_at=?, expires_at=? WHERE token_hash=?",
                      (now, now + SESSION_TTL, th))
            c.execute("UPDATE users SET last_seen_at=? WHERE id=?", (now, row["id"]))
        req.extra_headers.append(session_cookie_header(app.cfg, token, SESSION_TTL))
    return user


def first_value(form, key):
    v = form.get(key)
    return v[0] if v else ""


def login_user(app, ip, sub, limit=True):
    """sub로 사용자를 찾거나 만든다. 새 계정은 IP당 하루 5개까지(limit=False는 개발용 로그인만)."""
    sub_hash = hmac.new(app.pepper, sub.encode("utf-8"), hashlib.sha256).hexdigest()
    now = app.now()
    with app.db.tx() as c:
        row = c.execute("SELECT id FROM users WHERE sub_hash=?", (sub_hash,)).fetchone()
        if row is not None:
            c.execute("UPDATE users SET last_seen_at=? WHERE id=?", (now, row["id"]))
            return row["id"]
        if limit:
            app.limit(ip, "new_account")
        cur = c.execute("INSERT INTO users(sub_hash, created_at, last_seen_at) VALUES(?,?,?)",
                        (sub_hash, now, now))
        return cur.lastrowid


def create_session(app, user_id):
    token = secrets.token_urlsafe(32)
    now = app.now()
    with app.db.tx() as c:
        c.execute("INSERT INTO sessions(token_hash, user_id, created_at, last_used_at, expires_at)"
                  " VALUES(?,?,?,?,?)", (sha256_hex(token), user_id, now, now, now + SESSION_TTL))
    return token


# ---- 신원 제공자 연결부. AUTH_MODE 에 따라 구글 직접(google) 또는 중앙 계정 서비스(central)를 쓴다.
#   provider_begin(app, req)  -> (이동할 주소, 같이 내릴 쿠키 헤더 목록)
#   provider_finish(app, req) -> 사용자 식별 값(sub). 실패하면 TokenError(사유 코드)
# 세션, 사용자 행(login_user), 저장은 이 아래 라우트가 맡고 제공자와 무관하다.

def provider_begin(app, req):
    cfg = app.cfg
    if cfg.central:
        location, cookie = acct_begin(cfg.acct_public, cfg.acct_client_id, cfg.origin + "/api/auth/callback",
                                      switch=req.query.get("switch") == "1")
        return location, [login_cookie_header(cfg, cookie, LOGIN_COOKIE_TTL)]
    c = secrets.token_urlsafe(32)
    params = urllib.parse.urlencode({
        "client_id": cfg.client_id,
        "redirect_uri": cfg.origin + "/api/auth/callback",
        "response_type": "id_token",
        "response_mode": "form_post",
        "scope": "openid",
        "state": c,
        "nonce": sha256_hex(c),
        "prompt": "select_account",
    })
    return GOOGLE_AUTH_URL + "?" + params, [login_cookie_header(cfg, c, LOGIN_COOKIE_TTL)]


def provider_finish(app, req):
    cfg = app.cfg
    if cfg.central:
        return central_finish(app, req)
    if req.ctype != "application/x-www-form-urlencoded":
        raise TokenError("state")
    form = urllib.parse.parse_qs(req.body.decode("utf-8", "replace"), max_num_fields=10,
                                 keep_blank_values=True)
    state = first_value(form, "state")
    c = req.cookies.get(cfg.login_cookie)
    # 로그인 CSRF 방지: 우리가 이 브라우저에 내린 상태 값과 같아야 한다.
    if not c or not state or not hmac.compare_digest(c.encode("utf-8"), state.encode("utf-8")):
        raise TokenError("state")
    if "error" in form:
        raise TokenError("google")
    return verify_id_token(app, first_value(form, "id_token"), sha256_hex(c))


def central_finish(app, req):
    """중앙이 돌려보낸 GET 콜백을 검사하고 코드를 내부망에서 sub로 바꾼다. 사유 코드는 설계서 5.9절."""
    cfg = app.cfg
    try:
        code, verifier = acct_finish(req.query, req.cookies.get(cfg.login_cookie))
        secret = read_acct_secret(cfg)
        if secret is None:
            raise AcctError("unavailable")
        out = acct_exchange(cfg.acct_internal, cfg.acct_client_id, secret, cfg.origin + "/api/auth/callback",
                            code, verifier, post=app.acct_post, now=app.clock)
    except AcctError as e:
        raise TokenError(e.reason)
    # out["legacy_google_sub"]는 낙하점에 옛 구글 사용자가 없어서 쓰지 않는다(있게 되면 login_user에서 잇는다).
    return out["sub"]


@route("GET", "/api/auth/start")
def h_auth_start(app, req):
    if not login_available(app):
        # 설정이 끝나기 전에 사용자가 오류 화면으로 가지 않게, 안내와 함께 게임으로 돌려보낸다.
        return Resp(303, location="/?login=fail&r=unavailable")
    location, cookies = provider_begin(app, req)
    return Resp(302, headers=cookies, location=location)


def finish_callback(app, req):
    clear = login_cookie_header(app.cfg, "", 0)

    def fail(reason):
        return Resp(303, headers=[clear], location="/?login=fail&r=" + reason)

    try:
        sub = provider_finish(app, req)
    except TokenError as e:
        return fail(e.code)
    try:
        user_id = login_user(app, req.ip, sub)
    except ApiError:
        return fail("rate")
    token = create_session(app, user_id)
    return Resp(303, headers=[clear, session_cookie_header(app.cfg, token, SESSION_TTL)],
                location="/?login=ok")


@route("POST", "/api/auth/callback", form_post=True)
def h_auth_callback(app, req):
    """google 모드의 구글 form_post 콜백. central 모드에서는 없는 경로다."""
    if app.cfg.central:
        raise ApiError(404, "not_found")
    return finish_callback(app, req)


@route("GET", "/api/auth/callback")
def h_auth_callback_get(app, req):
    """central 모드의 중앙 콜백(GET 이동). google 모드에서는 없는 경로다."""
    if not app.cfg.central:
        raise ApiError(404, "not_found")
    return finish_callback(app, req)


SUB_RE = re.compile(r"a1_[A-Za-z0-9_-]{43}")


@route("POST", "/api/auth/events", signed=True)
def h_auth_events(app, req):
    """중앙이 보내는 사건(delete, logout). 서명과 시각과 재전송을 검사한다. Caddy는 이 경로를 바깥에서 막는다."""
    cfg = app.cfg
    secret = read_acct_secret(cfg) if cfg.central else None
    if secret is None:
        raise ApiError(404 if not cfg.central else 401, "not_found" if not cfg.central else "bad_signature")
    try:
        with app.acct_lock:
            event = acct_verify_event(secret, cfg.acct_client_id, req.headers, "/api/auth/events", req.body,
                                      app.acct_seen, now=app.clock)
    except AcctError as e:
        raise ApiError(400 if e.reason == "invalid" else 401, "bad_request" if e.reason == "invalid" else "bad_signature")
    kind, sub = event.get("type"), event.get("sub")
    if kind not in ("delete", "logout") or not isinstance(sub, str) or not SUB_RE.fullmatch(sub):
        raise ApiError(400, "bad_request")
    sub_hash = hmac.new(app.pepper, sub.encode("utf-8"), hashlib.sha256).hexdigest()
    with app.db.tx() as c:
        row = c.execute("SELECT id FROM users WHERE sub_hash=?", (sub_hash,)).fetchone()
        if row is not None:
            if kind == "delete":
                c.execute("DELETE FROM users WHERE id=?", (row["id"],))      # 세션과 저장은 CASCADE
            else:
                c.execute("DELETE FROM sessions WHERE user_id=?", (row["id"],))
    return Resp(200, {"ok": True})        # 사용자가 없어도 200이다


DEV_CLIENT_ID = "dev-no-client-id.apps.googleusercontent.com"
DEV_NAME_RE = re.compile(r"[A-Za-z0-9_-]{1,32}")


@route("GET", "/api/dev/login")
def h_dev_login(app, req):
    """개발 전용 가짜 로그인(구글 없이 세션 발급). --dev가 아니면 없는 경로와 똑같이 404다."""
    if not app.cfg.dev:
        raise ApiError(404, "not_found")
    name = req.query.get("name", "tester")
    if not DEV_NAME_RE.fullmatch(name):
        raise ApiError(400, "bad_request")
    user_id = login_user(app, req.ip, "dev:" + name, limit=False)
    token = create_session(app, user_id)
    return Resp(303, headers=[session_cookie_header(app.cfg, token, SESSION_TTL)], location="/?login=ok")


@route("POST", "/api/auth/logout", login="required")
def h_auth_logout(app, req):
    with app.db.tx() as c:
        c.execute("DELETE FROM sessions WHERE token_hash=?", (req.user["session_hash"],))
    req.extra_headers[:] = []
    return Resp(200, {"ok": True}, [session_cookie_header(app.cfg, "", 0)])


@route("GET", "/api/me", login="required")
def h_me(app, req):
    u = req.user
    with app.db.read() as c:
        row = c.execute("SELECT version FROM saves WHERE user_id=?", (u["id"],)).fetchone()
    return Resp(200, {"user": {"id": u["id"], "createdAt": u["created_at"]},
                      "hasSave": row is not None, "saveVersion": row["version"] if row else 0})


@route("DELETE", "/api/me", login="required")
def h_me_delete(app, req):
    if req.json().get("confirm") != "DELETE":
        raise ApiError(400, "bad_request")
    with app.db.tx() as c:
        c.execute("DELETE FROM users WHERE id=?", (req.user["id"],))     # 세션과 저장은 CASCADE
    req.extra_headers[:] = []
    return Resp(200, {"ok": True}, [session_cookie_header(app.cfg, "", 0)])


# ---------------------------------------------------------------- 저장

@route("GET", "/api/me/save", login="required")
def h_save_get(app, req):
    with app.db.read() as c:
        row = c.execute("SELECT version, updated_at, json FROM saves WHERE user_id=?",
                        (req.user["id"],)).fetchone()
    if row is None:
        raise ApiError(404, "no_save")
    return Resp(200, {"version": row["version"], "updatedAt": row["updated_at"],
                      "save": json.loads(row["json"])})


def is_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


@route("PUT", "/api/me/save", login="required")
def h_save_put(app, req):
    app.limit(req.ip, "save")
    body = req.json()
    base, updated, save = body.get("baseVersion"), body.get("updatedAt"), body.get("save")
    if not is_int(base) or base < 0 or not is_int(updated) or not 0 <= updated <= MAX_TIME_MS:
        raise ApiError(400, "bad_request")
    if not isinstance(save, dict) or not is_int(save.get("version")) or save["version"] != SAVE_VERSION:
        raise ApiError(400, "bad_request")
    text = json.dumps(save, ensure_ascii=False, separators=(",", ":"))
    now = app.now()
    with app.db.tx() as c:
        row = c.execute("SELECT version FROM saves WHERE user_id=?", (req.user["id"],)).fetchone()
        cur = row["version"] if row else 0
        if cur != base:
            raise ApiError(409, "conflict", extra={"version": cur})
        c.execute("INSERT INTO saves(user_id, version, updated_at, received_at, json) VALUES(?,?,?,?,?)"
                  " ON CONFLICT(user_id) DO UPDATE SET version=excluded.version,"
                  " updated_at=excluded.updated_at, received_at=excluded.received_at, json=excluded.json",
                  (req.user["id"], cur + 1, updated, now, text))
    return Resp(200, {"version": cur + 1, "updatedAt": updated})


# ---------------------------------------------------------------- CLI

def ensure_client_id(cfg):
    """google 모드의 운영은 GOOGLE_CLIENT_ID가 필수다. 개발 모드는 없어도 뜬다(/api/dev/login만 쓴다)."""
    if cfg.central:
        return
    if not cfg.client_id:
        if not cfg.dev:
            sys.exit("GOOGLE_CLIENT_ID 환경 변수가 필요합니다.")
        cfg.client_id = DEV_CLIENT_ID


def ensure_dev_safe(cfg):
    """--dev 인데 공개 주소(https://)가 설정되어 있으면 운영 설정에 실수로 --dev 가 들어간 것이므로 종료한다."""
    if cfg.dev and cfg.origin.lower().startswith("https://"):
        sys.exit("--dev 는 PUBLIC_ORIGIN 이 https:// 인 환경에서 쓸 수 없습니다(개발용 로그인이 공개됩니다).")


def cmd_serve(args):
    dev = "--dev" in args
    static = host = port = None
    i = 0
    rest = [a for a in args if a != "--dev"]
    while i < len(rest):
        if rest[i] == "--static" and i + 1 < len(rest):
            static = rest[i + 1]
            i += 2
        elif rest[i] == "--host" and i + 1 < len(rest):
            host = rest[i + 1]
            i += 2
        elif rest[i] == "--port" and i + 1 < len(rest):
            port = int(rest[i + 1])
            i += 2
        else:
            sys.exit("알 수 없는 인자: " + rest[i])
    cfg = config_from_env(dev=dev, static=static, host=host, port=port)
    ensure_dev_safe(cfg)
    ensure_client_id(cfg)
    app = App(cfg)
    app.start_janitor()
    server = make_server(app)
    print("serve %s:%d origin=%s dev=%s" % (cfg.host, cfg.port, cfg.origin, cfg.dev), flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        app.close()


def cmd_stats(args):
    app = App(config_from_env())
    try:
        with app.db.read() as c:
            users = c.execute("SELECT COUNT(*) FROM users").fetchone()[0]
            saves = c.execute("SELECT COUNT(*) FROM saves").fetchone()[0]
        print("사용자 %d명, 저장 %d개" % (users, saves))
    finally:
        app.close()


COMMANDS = {"serve": cmd_serve, "stats": cmd_stats}


def main(argv=None):
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")     # 컨테이너 로케일과 상관없이 한글이 깨지지 않게
    argv = list(sys.argv[1:] if argv is None else argv)
    if argv and argv[0].startswith("--"):
        argv.insert(0, "serve")          # `fallpoint_api.py --dev`는 `serve --dev`와 같다
    if not argv or argv[0] not in COMMANDS:
        sys.exit(__doc__)
    COMMANDS[argv[0]](argv[1:])


if __name__ == "__main__":
    main()
