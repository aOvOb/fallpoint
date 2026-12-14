# 낙하점 계정 설계: 구글 로그인과 저장 동기화

기준일 2026-12-14. 다른 게임(등불지기)의 계정 설계를 이 게임에 맞게 줄였다. 저장 데이터의 모양은 `src/save.js`를 따른다.

**로그인 방식 갱신(2026-12-15):** 서버는 `AUTH_MODE`로 두 방식을 고른다. `google`(기본)은 아래 0, 5장대로 구글에 직접 로그인한다. `central`은 중앙 계정 서비스(accounts)에 로그인을 맡긴다. 인가 코드와 PKCE, 내부망 서명 교환, `/api/auth/events` 사건은 `CENTRAL_AUTH_DESIGN.md`를 따른다. 구현은 `server/fallpoint_api.py`의 `provider_begin`, `provider_finish`, 콜백 라우트에 있고, 클라이언트 경로(`/api/auth/start`, `/api/me`, 저장 API)는 두 모드가 같다. 전환은 `bash tools/deploy-api.sh --auth-mode central`이다.

---

## 0. 결정과 근거

**결정:** 게스트로 바로 플레이하고, 구글 로그인은 선택 기능이다. 로그인하면 저장 데이터 전체(보관함, 장비, 재료, 설정, 기록)를 서버에 맞춰 두고 기기 사이에 이어 한다. 순위표는 이번 범위에 넣지 않는다. 심층 낙하의 최고 깊이 순위는 후속 작업이다.

**로그인 방식:** 구글 OpenID Connect 리디렉션. `response_type=id_token`, `response_mode=form_post`, 범위는 `openid`만 쓴다.

**근거:**
- 외부 스크립트가 필요 없다. 메뉴 단추가 같은 출처의 `/api/auth/start`로 이동하기만 하면 된다.
- `id_token`을 서버가 직접 POST로 받으므로 클라이언트 비밀이 없다. 서버는 구글 공개키(JWKS)로 서명만 검증한다.
- 범위가 `openid`뿐이라 토큰에 이메일, 이름, 사진이 없다. 서버가 받는 개인 식별 값은 `sub`(구글 계정 고유 번호) 하나이고, 그것도 비밀 값(pepper)으로 HMAC을 친 해시만 저장한다.
- 서버는 파이썬 표준 라이브러리와 SQLite만 쓴다. 컨테이너는 `python:3.12-alpine`에 스크립트를 읽기 전용으로 마운트한다.

## 1. 기능 범위

| 구분 | 게스트 | 로그인 |
|---|---|---|
| 플레이 | 바로 시작, 오프라인 가능 | 같음 |
| 저장 | 이 기기 localStorage | localStorage와 서버에 같이 둠. 기기 사이 동기화 |

- 로그인은 시작 화면이나 거점에서만 시작한다. 판이 진행 중이면 막는다. 구글로 이동하면 페이지가 끝나기 때문이다.
- 로그아웃해도 이 기기의 저장은 지우지 않는다. 계속 게스트로 쓴다.
- 서버나 네트워크가 없으면 조용히 게스트로 동작한다. `/api`가 없는 곳(정적 파일만 있는 환경)에서는 로그인 UI를 숨긴다.
- 하지 않는 것: 순위표, 닉네임, 프로필, 이메일 알림, 관리자 화면.

## 2. 저장 동기화

서버는 저장 데이터를 JSON 덩어리 하나로 보관한다. 내용은 클라이언트의 `validateSave`가 검증하고, 서버는 "JSON 객체이고 `version`이 정수 1이다"만 본다.

**서버 기록:** 사용자당 한 행. `version`(PUT 성공마다 1씩 늘어남, 처음엔 행이 없음), `updatedAt`(클라이언트가 보낸 변경 시각, 밀리초), 본문.

**클라이언트 기록(localStorage 별도 키):** `uid`, `baseVersion`(마지막으로 서버와 맞춘 version), `localUpdatedAt`(이 기기 저장이 마지막으로 바뀐 시각), `dirty`(서버에 아직 못 올린 변경이 있는지).

### 충돌 규칙

로그인 확인 직후와 이후 저장 때 아래 순서로 정한다.

| 상황 | 동작 |
|---|---|
| 서버에 저장이 없음 | 이 기기 저장을 올린다(처음 로그인한 기기의 게스트 저장 포함). 기기 저장이 새 게임 그대로면 올리지 않는다 |
| 서버에 있고 이 기기가 같은 계정과 처음 만남(`baseVersion`이 없음) | **진행도가 큰 쪽**을 쓴다. 같으면 서버 판을 쓴다 |
| 서버 version이 `baseVersion`과 같고 기기가 변경됨 | 기기 판을 올린다 |
| 서버 version이 더 크고 기기는 변경 없음 | 서버 판을 내려받아 적용한다 |
| 서버 version이 더 크고 기기도 변경됨 | **더 최근 `updatedAt`**을 쓴다. 같으면 서버 판을 쓴다 |

- 진행도 = `unlockedTier * 1000000 + (심층 낙하 최고 깊이의 합) * 1000 + stats.runs`. 큰 쪽이 이긴다.
- 지는 쪽 저장은 버리지 않는다. 이 기기 localStorage의 백업 키(`nakhajeom.save.backup.v1`)에 하나만 남긴다(새 충돌이 생기면 덮어씀).
- 사용자에게 고르게 하는 화면은 만들지 않는다. 화면 없이 규칙으로 정하고 백업으로 안전망을 둔다.
- 내려받은 저장은 판이 진행 중이 아닐 때만 적용한다. 진행 중이면 판이 끝날 때까지 미룬다.
- 올리기는 저장이 바뀔 때마다 하지 않고 디바운스한다(마지막 변경 뒤 5초, 탭을 숨길 때 즉시).
- 올리기 요청은 `baseVersion`을 싣는다. 서버 version과 다르면 409 `conflict`를 돌려주고 현재 version을 알려 준다. 클라이언트는 위 표대로 다시 정한다. 낙관적 동시성이라 두 기기가 동시에 올려도 한쪽만 이긴다.

### 크기 상한

- 요청 본문 128KB 이하(`PUT /api/me/save`). 초과는 413 `too_large`. 기본 저장은 약 1KB, 보관함 120칸을 채워도 약 50KB이다.
- `Content-Length`가 없거나 chunked이면 411.
- 저장 올리기는 사용자 IP당 분당 30회로 제한한다.

## 3. 계정 삭제

`DELETE /api/me`에 `{ "confirm": "DELETE" }`를 보내면 사용자, 세션, 저장 행을 모두 지우고 쿠키를 지운다. 클라이언트는 확인 창을 두 번 거친다. 이 기기의 localStorage 저장은 지우지 않는다(게스트로 계속 쓴다).

## 4. API

모든 응답은 JSON이고 `Cache-Control: no-store`다. 예외는 `/api/auth/start`(302)와 `/api/auth/callback`(303)이다. 오류는 `{ "error": "<코드>" }`.

쓰기 요청(POST, PUT, DELETE)은 `Origin`이 서버의 공개 주소와 정확히 같고, 본문이 있으면 `Content-Type: application/json`이고, `Content-Length`가 한도 이하여야 한다. `duckdns.org`는 공개 접미사라서 다른 하위 도메인에서 오는 요청을 SameSite만으로는 막을 수 없기 때문이다. 구글 콜백만 예외이고 대신 상태 쿠키로 보호한다.

| 메서드, 경로 | 로그인 | 설명 |
|---|---|---|
| `GET /api/health` | X | `{ "ok": true, "version": "1.0.0", "login": true }`. `login`은 `LOGIN_READY`가 켜졌는지 |
| `GET /api/auth/start` | X | 302로 구글 인증 주소. 상태 쿠키 발급. `LOGIN_READY`가 꺼져 있으면 303 `/?login=fail&r=unavailable` |
| `POST /api/auth/callback` | X | 구글이 form으로 `id_token`, `state`를 보냄. 성공 시 303 `/?login=ok`, 실패 시 `/?login=fail&r=<state, token, aud, exp, nonce, google, rate>` |
| `GET /api/dev/login?name=` | X | `--dev`에서만. 아니면 404 |
| `POST /api/auth/logout` | O | 세션 삭제 |
| `GET /api/me` | O | `{ "user": { "id", "createdAt" }, "hasSave": true, "saveVersion": 3 }` |
| `DELETE /api/me` | O | 계정 삭제 |
| `GET /api/me/save` | O | `{ "version", "updatedAt", "save" }`. 저장이 없으면 404 `no_save` |
| `PUT /api/me/save` | O | 요청 `{ "baseVersion", "updatedAt", "save" }`. 성공 `{ "version", "updatedAt" }`. version 불일치는 409 `{ "error": "conflict", "version": N }` |

오류 코드: `no_session`(401), `forbidden`(403), `not_found`(404), `no_save`(404), `bad_request`(400), `conflict`(409), `too_large`(413), `length_required`(411), `rate_limited`(429, `Retry-After`), `server_error`(500).

## 5. 로그인 흐름

1. 메뉴의 "구글로 로그인"을 누른다. 판이 진행 중이면 막는다.
2. 클라이언트가 `/api/auth/start`로 이동한다.
3. 서버가 무작위 값 `c`를 만들고 쿠키 `__Host-fp_login=c`(10분, HttpOnly, Secure, SameSite=None)를 내린 뒤 구글로 302 한다. `state=c`, `nonce=sha256(c)`.
4. 구글이 `POST /api/auth/callback`으로 `id_token`, `state`를 보낸다.
5. 서버가 상태 쿠키와 `state`를 비교하고, `alg`가 RS256인지, 서명(JWKS), `iss`, `aud`, `azp`, `exp`, `iat`, `nonce`를 확인한다. 통과하면 사용자를 찾거나 만들고 세션 쿠키 `__Host-fp_s`(180일, HttpOnly, Secure, SameSite=Lax)를 내린다.
6. 303으로 `/?login=ok`로 돌아가고 클라이언트가 `/api/me`와 저장을 맞춘다. 돌아갈 주소는 고정이라 오픈 리디렉션이 없다.

구글과 맞닿는 코드는 서버의 `provider_begin`, `provider_finish` 두 함수(와 ID 토큰 검증)에 모여 있다. 나중에 중앙 계정 서비스로 옮길 때 이 둘만 바꾸면 되고, 세션, 사용자 행, 저장, 클라이언트가 쓰는 경로(`/api/auth/start`, `/api/me`)는 그대로다.

세션 값은 무작위 32바이트이고 DB에는 SHA-256 해시만 둔다. `--dev`에서는 쿠키 이름의 `__Host-`와 `Secure`를 뺀다.

## 6. 요청 제한과 보안

- 메모리 토큰 버킷: 전체 분당 120, 인증 분당 10, 새 계정 IP당 하루 5, 저장 올리기 분당 30. IP는 Caddy가 넣는 `X-Real-IP`만 믿고 디스크에 남기지 않는다.
- 컨테이너는 포트를 열지 않고 Caddy만 접근한다.
- 로그에는 오류 종류와 경로만 남긴다. 토큰, 쿠키, `sub`, IP는 남기지 않는다.
- 구글 클라이언트 ID는 공개 값이다. 비밀은 pepper(서버 데이터 폴더, 백업 대상)뿐이고 레포에 넣지 않는다.

## 7. 배포

`deploy/install-api.sh`가 `/srv/stack`에 `fallpoint-api` 컨테이너를 더하고 Caddy에 `/api/*` 프록시를 추가한다. `GOOGLE_CLIENT_ID`는 같은 서버의 다른 게임이 쓰는 `/srv/stack/game.env` 값을 재사용한다. 구글 콘솔에서 이 게임의 주소를 승인 목록에 더해야 한다.

- 승인된 JavaScript 원본: `https://fallpoint.aovob7.duckdns.org`
- 승인된 리디렉션 URI: `https://fallpoint.aovob7.duckdns.org/api/auth/callback`

## 8. 구글 콘솔 설정 전의 동작

`LOGIN_READY`는 처음 설치 때 0이다. 이때 로그인 단추를 누르면 서버가 구글로 보내지 않고 게임으로 되돌려 보내며, 화면에는 "로그인을 준비 중이에요"만 나온다. 구글 콘솔에 위 두 주소를 등록한 뒤 `bash tools/deploy-api.sh --enable-login`으로 켠다.

## 9. 후속

- 심층 낙하 최고 깊이 순위표(판 요약 제출, 검증, 닉네임).
- 충돌 때 사용자가 고르는 화면(지금은 규칙과 백업).
