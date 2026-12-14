# 중앙 로그인 설계: accounts.aovob7.duckdns.org

기준일 2026-12-15. 서버의 여러 서비스가 구글 로그인을 하나의 중앙 계정 서비스로 모으는 설계다. 아래 파일을 읽고 썼다. "확인 필요"는 아직 검증하지 못한 부분이다.

- 낙하점: `docs/ACCOUNT_DESIGN.md`, `server/fallpoint_api.py`, `deploy/install-api.sh`, `tools/deploy.sh`, `tools/deploy-api.sh`, `src/account.js`
- 등불지기: `lw-daily-server/DESIGN-ACCOUNT.md`, `server/game_api.py`, `deploy/install-game.sh`, `deploy/README.md`
- OwL 서버: `Owl-player/OwL-server/Caddyfile`, `docker-compose.yml`, `authgate/authgate.py`, `ops/owl-backup`

용어
- **중앙(accounts)**: 새로 만드는 계정 서비스. 구글에 등록하는 곳은 이것 하나다.
- **앱**: 중앙에 로그인을 맡기는 서비스(낙하점, 등불지기). 앱 서버를 "클라이언트"라고도 부른다.
- **인가 코드**: 중앙이 브라우저를 통해 앱에 건네는 1회용 값. 앱 서버가 이것을 중앙에 내고 사용자 식별자를 받는다.
- **PKCE**: 앱이 무작위 값(verifier)을 만들고 그 해시(challenge)만 먼저 보내는 방식. 코드를 가로채도 verifier가 없으면 쓸 수 없다.
- **pairwise 식별자**: 같은 사람이라도 앱마다 다르게 보이는 사용자 번호.

---

## 0. 결정

**결정:** 파이썬 표준 라이브러리로 작은 중앙 계정 서비스(`accounts` 컨테이너)를 새 레포 `C:\Users\junys\dev\accounts`에 만든다. 중앙만 구글에 등록하고, 앱은 인가 코드와 PKCE로 중앙에 로그인을 맡긴 뒤 도커 내부망에서 서명한 요청으로 코드를 바꾼다. 사용자 식별자는 앱마다 다른 pairwise 값이다.

**근거:**
- 구글 콘솔 변경이 한 번으로 끝난다. 새 앱은 서버 설정 파일 한 줄과 비밀 파일 하나로 붙는다.
- 앱의 쿠키는 지금처럼 자기 하위 도메인 안에만 있다. 부모 도메인 쿠키를 쓰지 않으므로 gonic, yubal 같은 남의 코드에 로그인 값이 가지 않는다.
- 기존 방식(`python:3.12-alpine`, 스크립트 읽기 전용 마운트, SQLite, 메모리 64MB 상한)을 그대로 따른다. 구글 토큰 검증 코드는 `fallpoint_api.py`에 이미 시험까지 끝난 것을 옮긴다.
- 낙하점 서버에는 이미 구글 연결부가 `provider_begin`, `provider_finish` 두 함수로 모여 있다(`fallpoint_api.py` 873행). 이 두 함수와 콜백 라우트만 바꾸면 된다.

---

## 1. 현재 구조와 제약

| 항목 | 지금 상태 | 설계에 주는 영향 |
|---|---|---|
| 공개 접미사 | `duckdns.org`가 공개 접미사 목록(PSL)에 있다(2026-12-15 목록에서 확인). 그래서 `aovob7.duckdns.org`가 등록 가능 도메인이다 | `Domain=aovob7.duckdns.org` 쿠키를 브라우저가 받아 주고, 모든 `*.aovob7` 하위 도메인이 그 쿠키를 받는다(authgate가 실제로 이렇게 동작 중). 또 모든 하위 도메인이 서로 "같은 사이트"라서 SameSite로는 서로의 요청을 막지 못한다 |
| authgate | 비밀번호 사용자 파일, HMAC 서명 쿠키 `aovob_session`, `COOKIE_DOMAIN=aovob7.duckdns.org`. music, admin, dl 앞의 `forward_auth` | 이미 부모 도메인 공유 쿠키(선택지 b)를 쓴다. 관리자 한두 명용이라 공개 게임 사용자와 섞지 않는다 |
| 등불지기 | 구글 `id_token` + `form_post`, JWKS 검증, `users.sub_hash = HMAC(game pepper, 구글 sub)`, 세션 쿠키 `__Host-lw_s` | 기존 사용자를 옮길 때 구글 sub로 다시 찾아야 한다(4.2) |
| 낙하점 | 등불지기와 같은 방식. `LOGIN_READY=0`으로 설치되어 아직 구글 로그인이 열리지 않았을 가능성이 높다 | 먼저 옮긴다. 실제 구글 사용자가 0명인지 `python fallpoint_api.py stats`로 확인 필요 |
| OwL | 자체 계정(관리자 이름과 비밀번호) | 이번 범위가 아니다 |
| 비밀 보관 | `game.env`는 600, `fallpoint.env`는 644("비밀 아님"). pepper는 데이터 폴더의 파일 | 클라이언트 비밀은 env가 아니라 데이터 폴더 파일로 둔다(6.6) |
| 백업 | `owl-backup`이 `game-data`(game.db, pepper)를 올린다. `fallpoint-data`는 목록에 보이지 않는다 | `accounts-data`를 더한다. `fallpoint-data` 누락은 확인 필요 |
| 서버 | 메모리 1GB급 무료 서버에 gonic, yubal, OwL 백엔드(JVM) 등이 함께 돈다 | 중앙은 메모리 64MB 상한 안에서 돈다 |

---

## 2. 선택지 비교

| 안 | 장점 | 단점 | 판단 |
|---|---|---|---|
| **(a) 작은 자체 제공자**: 인가 코드 + PKCE, 서버 간 교환 | 구글 등록 한 곳. 쿠키가 하위 도메인마다 따로라 피해 범위가 좁다. pairwise, 기존 사용자 연결, 삭제 전파를 사정에 맞게 넣을 수 있다. 기존 방식 그대로 | 보안 코드를 직접 쓰고 시험해야 한다(약 1000줄 예상, 그중 약 250줄은 낙하점 서버에서 옮김) | **추천** |
| (b) 부모 도메인 공유 쿠키 SSO | 가장 짧다. 코드 교환이 없다. authgate가 이미 이렇게 한다 | 쿠키가 gonic, yubal, 관리 화면까지 모든 하위 도메인으로 간다. 어느 하위 도메인이든 같은 이름 쿠키를 심을 수 있다. 모든 앱이 같은 검증 키를 가져야 해서 하나가 새면 전부 위험하다. 앱별 로그아웃과 pairwise가 안 된다 | 제외 |
| (c) authgate 확장 | 이미 Caddy 경로에 있다 | 관리자 문지기와 공개 사용자 로그인이 한 프로그램에 섞여, 버그 하나가 관리 화면, 다운로드 화면 노출로 이어진다. 부모 도메인 쿠키 구조라 (b)의 단점을 그대로 가진다. 앱 안의 사용자 번호를 주는 구조가 아니다. 코드도 OwL-server 레포에 있다 | 제외. 필요하면 나중에 authgate를 중앙의 클라이언트로 만든다 |
| (d) 기성 제품 | 검증된 코드 | Keycloak은 JVM이라 메모리 512MB 이상, Authentik과 Zitadel은 Postgres(와 Redis)가 필요해 1GB 서버에 무겁다. Authelia는 가볍지만 사용자를 파일이나 LDAP으로 관리하고 구글 위임 로그인이 없다(확인 필요). Pocket ID는 패스키 중심이다(구글 위임 지원 여부 확인 필요). Dex는 가볍고 구글 연결과 정적 클라이언트 설정이 있어 가장 가깝지만, sub에 구글 식별자가 인코딩되어 들어가고, pairwise와 삭제 전파가 없고, 앱마다 RS256 ID 토큰 검증을 다시 넣어야 한다. 이미지 갱신 관리도 늘어난다 | 제외. 차선은 Dex |

(a)에서 ID 토큰(JWT)은 만들지 않는다. 코드 교환이 내부망에서 서명된 요청과 서명된 응답으로 오가므로 응답 JSON 자체를 믿을 수 있다. 서명 키 관리와 JWKS 공개가 필요 없다. 흐름은 OIDC 모양을 따르지만 표준 OIDC 제공자는 아니다. 외부의 표준 클라이언트를 붙여야 할 때 ID 토큰을 더한다.

---

## 3. 구성도

```
[브라우저 / PWA]
   |  https (Caddy 443)
   v
caddy
  fallpoint.aovob7...  /api/*  -> fallpoint-api:8080
  game.aovob7...       /api/*  -> game:8080
  accounts.aovob7...   전부    -> accounts:8080     (공개 포트)

accounts (python:3.12-alpine, uid 10002, mem 64m)
  :8080  공개용  /authorize, /google/callback, /, /logout, /logout-all, /delete, /health
  :8081  내부용  /token   (Caddy가 이 포트로 보내지 않음, 도커 내부망에서만)
  /app/accounts.py (읽기 전용)
  /etc/accounts/clients.conf (읽기 전용)
  /data/accounts.db, /data/pepper, /data/pairwise_key, /data/clients/<id>.secret

앱 서버 (fallpoint-api, game)
  /data/acct_secret   중앙과 나눠 가진 클라이언트 비밀
  POST http://accounts:8081/token        (앱 -> 중앙, 서명)
  POST http://<앱>:8080/api/auth/events  (중앙 -> 앱, 서명. Caddy는 이 경로를 404로 막음)

중앙만 바깥으로: https://www.googleapis.com/oauth2/v3/certs (구글 JWKS)
```

---

## 4. 사용자 식별자

### 4.1 결정: 앱마다 다른 pairwise 식별자

```
google_hash = HMAC-SHA256(pepper, 구글 sub)                       # 중앙 DB users.google_hash
sub(앱)     = "a1_" + b64url(HMAC-SHA256(pairwise_key, client_id + "\0" + google_hash))
```

- 앱은 지금처럼 이 `sub`에 자기 pepper로 HMAC을 쳐서 `users.sub_hash`에 저장한다. 앱의 사용자 표는 바뀌지 않는다.
- 근거:
  - 앱끼리 사용자를 맞춰 볼 일이 없다. 한 앱의 DB가 새도 다른 앱의 사용자와 이어지지 않는다.
  - 비용은 HMAC 한 번이다. 운영자가 여러 앱을 묶어 볼 일(전체 차단 등)이 생기면 중앙에서 계산한다.
  - 내부 번호(`users.id`)가 아니라 `google_hash`에서 만든다. 그래서 중앙 DB를 잃어도 `pepper`와 `pairwise_key`만 남아 있으면 모든 앱의 식별자가 그대로다.
- 지킬 것: `client_id`, `pepper`, `pairwise_key`는 한 번 정하면 바꾸지 않는다. 바꾸면 그 앱의 모든 사용자가 새 사람이 된다.
- 접두사 `a1_`는 구글 sub(숫자만)와 섞이지 않게 하고, 나중에 형식을 바꿀 때 구분하는 용도다.

공통 식별자를 쓰지 않는 이유: 구현이 아주 조금 짧을 뿐이고, 앱 DB 하나가 새면 모든 앱에서 같은 사람을 맞춰 볼 수 있게 된다.

### 4.2 기존 등불지기 사용자를 끊지 않고 옮기기

등불지기 DB에는 `HMAC(game pepper, 구글 sub)`만 있다. 중앙은 구글 sub 원문을 저장하지 않는다. 그래서 첫 연결 때 한 번만 다시 잇는다.

1. `clients.conf`의 등불지기 줄에 `legacy` 표시를 단다.
2. 사용자가 `legacy` 앱에 **처음** 연결할 때(중앙 `grants` 표에 그 사용자와 앱의 행이 없을 때) 중앙은 세션이 있어도 구글 계정 선택을 한 번 거친다. 이때 구글 sub 원문을 손에 쥔다.
3. 중앙은 구글 sub 원문을 인가 코드 행의 `legacy_sub` 칸에 넣는다. 코드는 60초 안에 한 번만 쓰이고, 쓰거나 만료되면 그 칸을 지운다.
4. 코드 교환 응답에 `"legacy_google_sub": "<구글 sub>"`가 함께 간다(첫 연결일 때만).
5. 등불지기의 `login_user`:
   ```
   new = HMAC(pepper, sub)
   1) users.sub_hash == new 인 행이 있으면 그 사용자
   2) 없고 legacy_google_sub가 있으면 old = HMAC(pepper, legacy_google_sub)
      같은 트랜잭션에서 UPDATE users SET sub_hash=new, old_sub_hash=old, auth_src='acct' WHERE sub_hash=old
      바뀐 행이 있으면 그 사용자(닉네임, 기록, 성장 요소 그대로)
   3) 둘 다 없으면 새 사용자(auth_src='acct')
   ```
6. 이미 로그인된 기존 세션은 건드리지 않는다. 그 사용자는 다음에 다시 로그인할 때 이어진다.

- 버린 방법: 등불지기 pepper를 중앙에 복사해 `google_hash`를 같은 값으로 만들면 구글을 한 번 더 거치지 않아도 된다. 대신 두 서비스의 비밀이 섞인다. 옛 방식도 로그인마다 구글 선택을 거쳤으므로 한 번 더 거치는 비용이 작다.
- 낙하점에 이미 구글 사용자가 있다면 같은 `legacy` 표시로 똑같이 옮긴다.
- 중앙은 앱 사용자가 옛 사용자인지 모르므로 `legacy` 앱에 처음 오는 새 사용자도 구글 선택을 한 번 거친다. 한 사람당 한 번뿐이다.

---

## 5. 흐름 상세

### 5.1 앱에서 로그인 시작 (`GET /api/auth/start`, 앱 서버)
1. 무작위 `state`(32바이트), `verifier`(32바이트)를 만든다.
2. 쿠키 `__Host-fp_login=<state>.<verifier>; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax`를 내린다. 콜백이 GET으로 바뀌므로 지금의 `SameSite=None`이 필요 없다. `Strict`는 안 된다(구글을 거쳐 돌아오는 이동이라 Strict 쿠키가 빠진다).
3. 302로 중앙에 보낸다.
   ```
   https://accounts.aovob7.duckdns.org/authorize
     ?client_id=fallpoint
     &redirect_uri=https://fallpoint.aovob7.duckdns.org/api/auth/callback
     &response_type=code
     &state=<state>
     &code_challenge=b64url(sha256(verifier))
     &code_challenge_method=S256
     [&prompt=login]      ("다른 계정으로 로그인"일 때만)
   ```

### 5.2 중앙의 authorize 검사 (이 순서)
1. `client_id`가 `clients.conf`에 있다. 없으면 중앙 오류 페이지(400). **리디렉션하지 않는다.**
2. `redirect_uri`가 등록 값과 바이트 단위로 같다. 끝 슬래시, 대소문자, 쿼리 추가, 인코딩 차이 모두 불일치다. 다르면 오류 페이지(400). **리디렉션하지 않는다.**
3. 여기부터 실패는 `redirect_uri?error=<코드>&state=<state>`로 돌려보낸다. `response_type`이 `code`가 아님, `state`가 16~256자 b64url 문자가 아님, `code_challenge`가 43자 b64url이 아님, 방법이 `S256`이 아님은 `invalid_request`다. PKCE는 필수다.
4. 요청 제한(6.5). 넘으면 `temporarily_unavailable`.
5. 중앙 세션이 유효하고, `prompt=login`이 아니고, (`legacy` 앱이면) `grants` 행이 있으면 **바로 코드를 발급**하고 302로 돌려보낸다. 화면이 없다. 한 번 로그인한 브라우저에서는 다른 앱의 "로그인" 버튼 한 번으로 끝난다.
6. 그 밖에는 5.3으로 간다. 중간 안내 화면 없이 바로 구글로 보낸다(사용자는 이미 앱에서 "로그인"을 눌렀다).

### 5.3 중앙의 구글 왕복
1. 무작위 `c`를 만들고 `pending` 표에 `sha256(c)`를 키로 authorize 요청을 10분 둔다.
2. 쿠키 `__Host-acct_login=c; Max-Age=600; HttpOnly; Secure; SameSite=None`(구글이 다른 사이트에서 POST로 돌아오기 때문).
3. 302로 구글에 보낸다. 매개변수는 지금 낙하점 서버와 같다(`response_type=id_token`, `response_mode=form_post`, `scope=openid`, `state=c`, `nonce=sha256(c)`, `prompt=select_account`). `redirect_uri`는 `https://accounts.aovob7.duckdns.org/google/callback`.
4. `POST /google/callback`: 쿠키와 `state` 비교, `alg=RS256`, JWKS 서명, `iss`, `aud`, `azp`, `exp`, `iat`, `nonce` 검사. 코드는 `fallpoint_api.py`의 `verify_id_token`과 그 아래 함수를 그대로 옮긴다.
5. `google_hash`로 사용자를 찾거나 만든다(새 계정은 IP당 하루 5개). 중앙 세션을 만든다. 다른 사용자의 중앙 세션이 있었으면 그 세션을 지우고 바꾼다.
6. `pending`을 꺼내 코드를 발급하고 303으로 앱의 `redirect_uri?code=..&state=..`에 보낸다. `pending`이 "계정 페이지"이면 `/`로 보낸다.
7. 구글이 `error`를 보내면(사용자가 취소) 앱에 `error=access_denied`로 돌려보낸다. `pending`이 없거나 만료면 중앙 오류 페이지(앱 주소를 모르므로).

### 5.4 코드 발급
- 코드: 무작위 32바이트 b64url. DB에는 `sha256(code)`만 둔다.
- 함께 묶는 값: `client_id`, `redirect_uri`, `code_challenge`, `user_id`, `auth_time`, `legacy_sub`(4.2일 때만).
- 수명 60초, 1회용.
- 발급할 때 `grants(user_id, client_id)`를 만들거나 `last_at`을 갱신한다.

### 5.5 앱의 콜백과 코드 교환 (`GET /api/auth/callback`, 앱 서버)
1. 로그인 쿠키를 읽고 응답에서 지운다. 쿠키의 `state`와 주소의 `state`를 `compare_digest`로 비교한다. 다르면 `/?login=fail&r=state`.
2. `error`가 있으면 `/?login=fail&r=denied`(`temporarily_unavailable`이면 `unavailable`).
3. 내부망으로 교환한다(제한 시간 5초).
   ```
   POST http://accounts:8081/token
   Content-Type: application/json
   Authorization: AcctSig id=fallpoint, ts=<유닉스 초>, n=<무작위 16바이트 b64url>, sig=<서명>
   {"code": "...", "redirect_uri": "https://fallpoint.aovob7.duckdns.org/api/auth/callback", "code_verifier": "..."}
   ```
   서명 = `b64url(HMAC-SHA256(비밀, "req\n" + 경로 + "\n" + ts + "\n" + n + "\n" + sha256hex(본문)))`. 비밀 원문은 네트워크에 실리지 않는다.
4. 중앙의 검사: 서명, `ts`가 지금과 300초 이내, `client_id`와 `redirect_uri`가 코드에 묶인 값과 같음, `b64url(sha256(code_verifier)) == code_challenge`, 만료 전. 사용 처리는 `UPDATE codes SET used_at=?, legacy_sub=NULL WHERE code_hash=? AND used_at IS NULL`의 바뀐 행 수로 원자적으로 한다. 틀리면 400 `{"error":"invalid_grant"}`, 서명이 틀리면 401 `invalid_client`.
5. 응답:
   ```
   200 {"sub": "a1_...", "auth_time": 1765800000, "legacy_google_sub": "..."(4.2일 때만)}
   X-Acct-Sig: ts=<초>, sig=b64url(HMAC-SHA256(비밀, "res\n" + 요청의 n + "\n" + ts + "\n" + sha256hex(본문)))
   ```
   앱은 응답 서명을 검사한다. 같은 도커망의 다른 컨테이너가 응답을 바꿔 남의 `sub`를 넣는 공격을 막는다.
6. 앱은 `login_user(sub)`로 사용자를 찾거나 만들고, 지금처럼 자기 세션 쿠키(`__Host-fp_s`, 180일, Lax)를 내린 뒤 303으로 `/?login=ok`에 보낸다. 돌아갈 주소는 고정이다.
7. 교환이 네트워크 오류나 5xx면 `/?login=fail&r=exchange`, 400이면 `r=invalid`.

### 5.6 로그아웃

| 동작 | 어디서 | 하는 일 |
|---|---|---|
| 앱 로그아웃 | 앱의 기존 `POST /api/auth/logout` | 앱 세션만 지운다. 중앙 세션은 남아서 다음 "로그인"은 화면 없이 끝난다 |
| 다른 계정으로 로그인 | 앱 계정 화면의 링크 | `/api/auth/start?switch=1` -> `prompt=login`. 중앙이 세션을 무시하고 구글 선택을 거친다 |
| 이 브라우저에서 중앙 로그아웃 | 중앙 `/` 페이지, `POST /logout` | 중앙 세션만 지운다. 이미 로그인된 앱 세션은 그대로다(구글에서 로그아웃해도 다른 사이트가 로그아웃되지 않는 것과 같다) |
| 모든 기기에서 로그아웃 | 중앙 `/` 페이지, `POST /logout-all` | 이 사용자의 중앙 세션을 모두 지우고, 연결된 앱마다 `logout` 사건을 보낸다. 앱은 그 사용자의 세션을 모두 지운다 |

### 5.7 계정 삭제

| 동작 | 하는 일 |
|---|---|
| 앱 안에서 삭제(기존 `DELETE /api/me`) | 그 앱의 데이터만 지운다. 중앙 계정과 다른 앱은 그대로다. 다시 로그인하면 그 앱에서 새 사용자가 된다 |
| 중앙에서 삭제(`POST /delete`, `DELETE`를 입력해 확인) | 연결된 앱(`grants`)마다 그 앱의 pairwise `sub`로 `delete` 사건을 `outbox`에 넣는다. 그 뒤 중앙의 사용자, 세션, 연결, 코드 행을 지운다 |

사건 전달(중앙 -> 앱):
```
POST http://fallpoint-api:8080/api/auth/events
Authorization: AcctSig id=fallpoint, ts=.., n=.., sig=..   (5.5와 같은 서명, 접두만 "evt\n")
{"type": "delete" | "logout", "sub": "a1_..."}
```
- 앱: 서명과 `ts`(300초)를 검사하고, 최근 10분의 `n`을 메모리에 두어 재전송을 거부한다. `HMAC(pepper, sub)`로 사용자를 찾아 지우거나(`delete`) 세션만 지운다(`logout`). 사용자가 없어도 200이다.
- 중앙: 2xx를 받으면 `outbox` 행을 지운다. 실패하면 1분, 10분, 1시간, 6시간 간격으로 다시 보내고 30일 뒤 포기하며 로그를 남긴다.
- 이 경로는 Caddy에서 `respond 404`로 막는다. 서명이 1차 방어, Caddy 차단이 2차 방어다.

### 5.8 동의 화면
만들지 않는다. 모든 앱이 같은 운영자의 것이고 앱에 넘기는 값이 pairwise 번호 하나뿐이다. 다른 개발자의 앱을 붙이는 일이 생기면 그때 "이 앱에 연결할까요" 화면을 더한다. 대신 중앙 `/` 페이지에 "연결된 앱" 목록과 개인정보 안내(저장하는 값: 구글 sub의 HMAC, 연결된 앱, 세션 해시)를 둔다.

### 5.9 앱이 받는 실패 사유 코드
`state`, `denied`, `exchange`, `invalid`, `unavailable`, `rate`(앱의 새 계정 제한). 낙하점 `src/account.js`와 등불지기 클라이언트 안내 문구를 이 코드에 맞춘다.

---

## 6. 보안

### 6.1 오픈 리디렉트 방지
- `redirect_uri`는 등록 값과 정확히 같아야 한다. 패턴, 접두 일치, 와일드카드를 지원하지 않는다.
- `client_id`나 `redirect_uri`가 틀리면 어디로도 보내지 않고 중앙 오류 페이지를 보여 준다.
- 중앙 계정 페이지의 로그인 뒤 돌아갈 곳은 `/` 하나다. 앱이 돌아갈 곳도 `/?login=...` 고정이다.

### 6.2 코드
- 무작위 32바이트, DB에는 해시만, 60초, 1회용, `client_id`와 `redirect_uri`와 PKCE에 묶인다.
- 이미 쓴 코드가 다시 오면 거부하고 `code_reuse` 로그를 남긴다. 액세스 토큰을 발급하지 않으므로 따로 취소할 것은 없다.
- 정리 작업이 1분마다 만료된 코드와 `pending`을 지운다. 만료된 코드의 `legacy_sub`도 함께 사라진다.

### 6.3 CSRF와 로그인 CSRF
- 앱: `state` 쿠키 대조(지금과 같음)와 PKCE.
- 중앙의 구글 왕복: `__Host-acct_login` 대조와 `nonce`(지금과 같음).
- 중앙의 POST(`/logout`, `/logout-all`, `/delete`): `Origin`이 `https://accounts.aovob7.duckdns.org`와 정확히 같아야 한다. 모든 `*.aovob7` 하위 도메인이 같은 사이트라서 SameSite만으로는 막을 수 없다. `/delete`는 입력란에 `DELETE`를 쳐야 한다.
- `/authorize`의 자동 코드 발급: 다른 사이트가 사용자를 `/authorize`로 보내도 코드는 등록된 앱 주소로만 가고, 그 앱은 자기 `state` 쿠키가 없으므로 버린다.

### 6.4 쿠키

| 쿠키 | 용도 | 속성 | 수명 |
|---|---|---|---|
| `__Host-acct_s` | 중앙 세션 | HttpOnly, Secure, SameSite=Lax, Path=/, Domain 없음 | 30일, 하루 넘게 지나 쓰면 연장 |
| `__Host-acct_login` | 중앙의 구글 왕복 | HttpOnly, Secure, SameSite=None | 10분 |
| `__Host-fp_login`, `__Host-lw_login` | 앱의 로그인 시작 | HttpOnly, Secure, SameSite=Lax(지금 None에서 바꿈) | 10분 |
| `__Host-fp_s`, `__Host-lw_s` | 앱 세션 | 지금 그대로 | 180일 |

- `__Host-` 접두사는 Domain 속성을 금지한다. 형제 하위 도메인(dl, music 등)이 같은 이름의 쿠키를 심어 세션을 고정하는 공격(cookie tossing)을 막는다. 새 쿠키는 모두 이 접두사를 쓴다.
- 중앙 세션을 30일로 짧게 두는 이유: 중앙 세션 하나로 모든 앱에 조용히 로그인되기 때문이다.
- 세션 값은 무작위 32바이트, DB에는 SHA-256만 둔다(지금과 같음).

### 6.5 요청 제한 (중앙의 메모리 토큰 버킷, IP는 Caddy의 `X-Real-IP`만 믿음)

| 대상 | 기준 | 한도 |
|---|---|---|
| 공개 포트 전체 | IP | 분당 120 |
| `/authorize` | IP | 분당 30 |
| 구글로 보내기, `/google/callback` | IP | 분당 10 |
| 새 중앙 계정 | IP | 하루 5 |
| `/logout`, `/logout-all`, `/delete` | IP | 분당 10 |
| `/token` | client_id | 분당 60 |
| `outbox` 전송 | 앱 | 초당 5 |

앱의 기존 `auth` 제한(분당 10)은 그대로 둔다. 앱의 `new_account` 제한은 중앙이 같은 일을 하므로 지워도 되고 남겨도 해가 없다.

### 6.6 비밀 보관

| 값 | 위치 | 권한 | 바꿔도 되나 |
|---|---|---|---|
| `pepper`(구글 sub의 HMAC 키) | `/srv/stack/accounts-data/pepper` | 600, uid 10002 | **절대 안 됨** |
| `pairwise_key` | `/srv/stack/accounts-data/pairwise_key` | 600, uid 10002 | **절대 안 됨** |
| 클라이언트 비밀(중앙 쪽) | `/srv/stack/accounts-data/clients/<client_id>.secret` | 600, uid 10002 | 회전 가능(8.3) |
| 클라이언트 비밀(앱 쪽) | `/srv/stack/<앱>-data/acct_secret` | 600, 앱 uid 10001 | 같이 회전 |
| 구글 클라이언트 ID, 공개 주소 | `/srv/stack/accounts.env` | 644 | 공개 값 |

- 클라이언트 비밀을 `*.env`에 넣지 않는 이유: 환경 변수는 `docker inspect`로 보인다. 또 `fallpoint.env`는 일반 계정의 `docker compose`가 읽어야 해서 644로 두고 있다. 데이터 폴더의 파일은 pepper와 같은 방식(그 컨테이너 uid만 읽음)이라 이 문제가 없다.
- 중앙과 게임 서버가 다른 uid(10002, 10001)라서 서로의 비밀 파일을 읽지 못한다.
- `pepper`, `pairwise_key`는 설치 스크립트가 없을 때만 만들고, 있으면 절대 덮어쓰지 않는다(`install-game.sh`의 pepper 처리와 같음).

### 6.7 키 회전
- 서명 키: ID 토큰을 만들지 않으므로 없다.
- 구글 JWKS: 지금처럼 캐시 수명을 따르고 모르는 `kid`면 다시 받는다.
- 클라이언트 비밀: 8.3 절차. 중앙이 `<id>.secret`과 `<id>.secret.old`를 하루 동안 둘 다 받아 주므로 회전 중에도 로그인이 끊기지 않는다.
- `pepper`, `pairwise_key`: 회전하지 않는다. 새었을 때 할 수 있는 일은 "DB와 함께 있을 때 구글 계정과 잇기"뿐이다.
- 중앙 세션 전부 끊기: CLI `python accounts.py logout-everyone`.

### 6.8 그 밖
- 중앙 페이지는 서버가 만든 HTML만 쓰고 스크립트가 없다. 헤더는 7.4.
- 앱의 콜백은 화면을 그리지 않고 바로 303 한다. 코드가 든 주소가 화면에 남지 않는다. 앱 사이트에도 `Referrer-Policy no-referrer`를 더한다.
- 중앙 `--dev`: `/dev/login?name=`(구글 없이 사용자 만들기)를 둔다. `PUBLIC_ORIGIN`이 `https://`이면 `--dev`로 뜨지 않는다(낙하점의 `ensure_dev_safe`와 같음).

---

## 7. 데이터와 설정

### 7.1 `clients.conf` (`/srv/stack/accounts-clients.conf`, 644, 읽기 전용 마운트)
```
# client_id  이름      redirect_uri                                             events_url                                 표시
fallpoint    낙하점    https://fallpoint.aovob7.duckdns.org/api/auth/callback  http://fallpoint-api:8080/api/auth/events
game         등불지기  https://game.aovob7.duckdns.org/api/auth/callback       http://game:8080/api/auth/events           legacy
```
- 한 줄이 앱 하나다. 공백으로 나눈다. `client_id`는 `[a-z0-9-]{2,32}`.
- 시작할 때 모든 줄을 검사하고 하나라도 틀리면 뜨지 않는다. `redirect_uri`는 `https://<이름>.aovob7.duckdns.org/...`만, `events_url`은 `http://<서비스명>:<포트>/...`만 허용한다. 비밀 파일이 없는 줄도 시작 실패다.
- 바꾼 뒤에는 컨테이너를 다시 시작한다(몇 초). 진행 중인 구글 왕복은 `pending`이 DB에 있어 끊기지 않는다.

### 7.2 DB (`/data/accounts.db`, WAL, 연결 하나와 잠금, `user_version`으로 스키마 관리)
```sql
CREATE TABLE users (
  id           INTEGER PRIMARY KEY,
  google_hash  TEXT    NOT NULL UNIQUE,     -- HMAC(pepper, 구글 sub) hex
  created_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  auth_time    INTEGER NOT NULL,             -- 구글로 마지막 확인한 시각
  created_at   INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL
);
CREATE TABLE grants (
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT    NOT NULL,
  first_at  INTEGER NOT NULL,
  last_at   INTEGER NOT NULL,
  PRIMARY KEY (user_id, client_id)
);
CREATE TABLE pending (
  id_hash    TEXT PRIMARY KEY,               -- sha256(c)
  params     TEXT NOT NULL,                  -- authorize 요청(JSON) 또는 {"self":true}
  expires_at INTEGER NOT NULL
);
CREATE TABLE codes (
  code_hash    TEXT PRIMARY KEY,
  client_id    TEXT    NOT NULL,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  redirect_uri TEXT    NOT NULL,
  challenge    TEXT    NOT NULL,
  auth_time    INTEGER NOT NULL,
  legacy_sub   TEXT,                         -- 4.2일 때만. 사용 또는 만료 때 삭제
  expires_at   INTEGER NOT NULL,
  used_at      INTEGER
);
CREATE TABLE outbox (
  id         INTEGER PRIMARY KEY,
  client_id  TEXT    NOT NULL,
  sub        TEXT    NOT NULL,               -- 그 앱의 pairwise sub(사용자 행을 지운 뒤에도 보낼 수 있게)
  type       TEXT    NOT NULL,               -- delete | logout
  created_at INTEGER NOT NULL,
  next_at    INTEGER NOT NULL,
  tries      INTEGER NOT NULL DEFAULT 0
);
```
이메일, 이름, IP는 어디에도 없다.

### 7.3 compose 블록 (설치 스크립트가 없을 때만 덧붙임, `install-api.sh`와 같은 방식)
```yaml
  accounts:
    # 중앙 로그인(accounts.aovob7.duckdns.org). 코드 /srv/stack/accounts, 데이터 /srv/stack/accounts-data.
    image: python:3.12-alpine
    restart: unless-stopped
    user: "10002:10002"   # 게임 서버(10001)와 다른 uid
    command: ["python", "-u", "/app/accounts.py", "serve"]
    env_file:
      - ./accounts.env    # GOOGLE_CLIENT_ID(공개 값), PUBLIC_ORIGIN
    environment:
      TZ: Asia/Seoul
    expose: ["8080", "8081"]
    volumes:
      - ./accounts:/app:ro
      - ./accounts-clients.conf:/etc/accounts/clients.conf:ro
      - ./accounts-data:/data
    mem_limit: 64m
    read_only: true
    tmpfs: [/tmp]
    cap_drop: [ALL]
    security_opt: [no-new-privileges:true]
    pids_limit: 64
    logging: {driver: json-file, options: {max-size: "5m", max-file: "3"}}
```

### 7.4 Caddy 블록 (accounts 레포 `tools/deploy.sh`가 낙하점 `tools/deploy.sh`와 같은 awk 방식으로 관리)
```
accounts.aovob7.duckdns.org {
	encode zstd gzip
	header {
		Content-Security-Policy "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
		X-Content-Type-Options nosniff
		Referrer-Policy no-referrer
	}
	request_body {
		max_size 16KB
	}
	reverse_proxy accounts:8080 {
		header_up X-Real-IP {remote_host}
	}
}
```
- 접근 로그는 켜지 않는다(IP가 남는다).
- 앱 사이트 블록에는 `/api/*` 앞에 `handle /api/auth/events { respond 404 }`를 더한다.
- `form-action 'self'`이므로 중앙 페이지의 폼은 같은 출처로만 이동하게 만든다(폼 제출 뒤 다른 출처로 리디렉션하면 브라우저가 막을 수 있다).

---

## 8. 운영

### 8.1 새 앱 추가 (구글 콘솔 변경 없음)
1. 앱 서버에 클라이언트 코드(`acct_client.py`의 함수 4개, 10장 3번)를 넣고 `/api/auth/start`, `/api/auth/callback`(GET), `/api/auth/events`를 둔다.
2. 집 PC에서 한 줄 실행한다(스크립트가 ssh로 서버에서 돈다).
   ```
   bash tools/add-client.sh <client_id> <이름> https://<앱>.aovob7.duckdns.org/api/auth/callback http://<서비스>:8080/api/auth/events --app-data /srv/stack/<앱>-data --app-uid 10001
   ```
   스크립트가 하는 일: 같은 `client_id`가 있으면 멈춘다, 무작위 32바이트 비밀을 만들어 중앙(`accounts-data/clients/<id>.secret`)과 앱(`<앱>-data/acct_secret`)에 쓴다, `clients.conf`에 줄을 더한다(백업 뒤), `accounts`를 다시 시작한다, `/health`의 `clients` 목록에 새 앱이 보이는지 확인한다.
3. 앱 사이트 Caddy 블록에 events 404를 더하고 앱을 다시 시작한다.

### 8.2 앱 제거
`clients.conf`에서 줄을 지우고 비밀 파일을 지운 뒤 다시 시작한다. 그 앱의 `grants`는 CLI `forget-client <id>`로 지운다.

### 8.3 비밀 회전
`bash tools/add-client.sh --rotate <client_id> --app-data ... --app-uid ...`: 중앙의 `<id>.secret`을 `<id>.secret.old`로 옮기고 새 비밀을 양쪽에 쓴 뒤 중앙, 앱 순서로 다시 시작한다. 중앙은 하루 동안 두 비밀을 다 받고, 그 뒤 `.old`를 무시한다(파일 수정 시각 기준).

### 8.4 백업
- OwL-server `ops/owl-backup`에 더한다: `accounts.db`(SQLite `.backup` 사본), `pepper`, `pairwise_key`, `clients/*.secret`, `accounts-clients.conf`.
- `pepper`와 `pairwise_key`는 잃으면 다시 만들 수 없다. 잃으면 모든 앱의 모든 사용자가 새 사람이 된다.
- `fallpoint-data`가 백업 목록에 없는 것으로 보인다(확인 필요). 같은 작업에서 더한다.

### 8.5 로그
- 한 줄 형식: `login client=fallpoint via=session|google`, `authorize_error reason=redirect_uri`, `token_error reason=pkce|expired|reuse|sig client=game`, `event_fail client=game type=delete tries=3`.
- 쓰지 않는 것: `sub`, `google_hash`, 코드, 쿠키, `state`, IP.
- 도커 json-file 5MB x 3.

### 8.6 CLI
`python accounts.py serve [--dev]`, `stats`(사용자 수, 앱별 연결 수, 대기 사건 수), `clients`, `outbox`, `forget-client <id>`, `logout-everyone`.

### 8.7 점검
OwL-server `ops/owl_monitor.py`에 `https://accounts.aovob7.duckdns.org/health` 점검을 더하기를 권한다. 중앙이 멈추면 새 로그인만 안 되고, 이미 로그인된 앱 세션은 계속 동작한다.

---

## 9. 마이그레이션 순서

각 단계는 앞 단계가 합격한 뒤에 한다.

| 단계 | 내용 | 끊기는 것 | 되돌리기 |
|---|---|---|---|
| 1 | 중앙을 설치하고 Caddy 블록을 더한다. 사용자가 구글 콘솔에 리디렉션 URI를 더한다(12장). 중앙 `/`에서 구글 로그인이 되는지 본다 | 없음(아직 어떤 앱도 쓰지 않음) | 컨테이너와 Caddy 블록 제거 |
| 2 | 낙하점을 중앙에 붙인다(9.1). `add-client.sh fallpoint ...` 뒤 `--enable-login` | 낙하점 구글 로그인이 아직 열리지 않았다면 없음 | 설치 스크립트가 남긴 옛 `fallpoint_api.py` |
| 3 | 등불지기에 중앙 방식을 넣되 `AUTH_MODE=google`로 배포한다 | 없음(동작 변화 없음) | 옛 코드 |
| 4 | `add-client.sh game ...`(legacy 표시) 뒤 `AUTH_MODE=central`로 바꾼다 | 바꾸는 순간 구글에 가 있던 사용자(10분 이내)만 한 번 실패 | `AUTH_MODE=google`. 구글 모드의 `login_user`가 `old_sub_hash`도 찾으므로 이미 이어진 사용자도 그대로 들어온다 |
| 5 | 몇 주 뒤 `stats`로 `auth_src='acct'` 비율을 본다. 옛 구글 직접 코드, `old_sub_hash` 칸, 구글 콘솔의 game과 fallpoint 리디렉션 URI를 지운다 | 아직 한 번도 다시 로그인하지 않은 사용자는 세션이 살아 있는 동안 영향이 없고, 세션이 끝난 뒤 다시 로그인하면 legacy로 이어진다 | - |

### 9.1 낙하점 서버를 중앙 교환으로 바꾸는 방법
`fallpoint_api.py`는 연결부가 이미 나뉘어 있어 아래만 바꾼다.
- `Config`: 구글 `client_id`를 빼고 `acct_public`(기본 `https://accounts.aovob7.duckdns.org`), `acct_internal`(기본 `http://accounts:8081`), `acct_client_id`(기본 `fallpoint`), `acct_secret`(`/data/acct_secret`에서 읽음)을 더한다. `login_ready`는 "비밀 파일이 있고 `LOGIN_READY=1`"일 때만 참이다. `ensure_client_id`는 비밀 파일 검사로 바꾼다.
- `provider_begin`: 5.1대로 `state`, `verifier`, challenge를 만들고 중앙 주소와 Lax 로그인 쿠키를 돌려준다. `switch=1`이면 `prompt=login`. `login_cookie_header`의 SameSite를 `Lax`로 바꾼다.
- `provider_finish`: GET 쿼리의 `code`, `state`, `error`를 받아 5.5대로 검사하고 교환한다. 교환 함수는 `App(jwks_fetch=...)`처럼 주입할 수 있게(`acct_exchange=...`) 만들어 시험에서 가짜 중앙을 쓴다. 돌려주는 값은 `sub`(와 `legacy_google_sub`).
- `h_auth_callback`: `@route("GET", "/api/auth/callback")`로 바꾸고 `form_post=True`를 뗀다. 실패 사유는 5.9.
- 새 라우트 `POST /api/auth/events`: 5.7. `Origin` 검사 대신 서명 검사를 쓰는 경로로 등록한다(`FORM_POST_PATHS`와 같은 예외 목록).
- 구글 검증 코드(`GOOGLE_*` 상수, `verify_id_token`, JWKS 캐시, `rsa_verify_pkcs1_sha256`, 601~786행)는 중앙으로 옮기고 낙하점에서는 지운다.
- `users`, `sessions`, `saves` 표와 `login_user`, `create_session`, 저장 API는 바꾸지 않는다. 개발용 `/api/dev/login`도 그대로다.

### 9.2 등불지기 바꾸는 방법
- `game_api.py`의 `h_auth_start`, `h_auth_callback`(1040~1092행)을 낙하점처럼 `provider_begin`, `provider_finish`로 먼저 나눈다(동작 변화 없는 커밋). 그 뒤 `AUTH_MODE`에 따라 구글 또는 중앙 연결부를 고른다.
- 중앙 모드의 콜백은 GET `/api/auth/callback`, 구글 모드는 지금의 POST 그대로다. 메서드가 달라 둘이 함께 있을 수 있다.
- 스키마를 하나 올려 `users`에 `auth_src TEXT NOT NULL DEFAULT 'google'`, `old_sub_hash TEXT`(인덱스)를 더한다. 스키마를 올리기 전 백업은 기존 `backup_before_migrate`가 한다.
- `login_user`에 4.2의 다시 잇기를 넣는다. 구글 모드의 `login_user`는 `sub_hash` 다음에 `old_sub_hash`도 찾는다(되돌리기 대비).
- `stats`에 `auth_src`별 사용자 수를 보인다.
- `/api/auth/events`: 5.7. `delete`는 기존 `DELETE /api/me`와 같은 삭제 함수를 부른다.

---

## 10. 구현 단계

| 순서 | 파일 | 할 일 |
|---|---|---|
| 1 | `C:\Users\junys\dev\accounts\server\accounts.py` (새 레포) | HTTP 서버 두 개(8080 공개, 8081 내부), DB와 스키마, 토큰 버킷, `clients.conf` 읽기와 검사, 구글 검증(낙하점 601~786행 옮김), `/authorize`, `/google/callback`, `/token`, `/`, `/logout`, `/logout-all`, `/delete`, `/health`, `outbox` 전송 스레드, 정리 작업, CLI. 낙하점의 연결 수 제한, 본문 제한, 비루트 실행 방식을 그대로 가져온다 |
| 2 | `accounts\server\tests\` | 11.1의 시험. 시험 키는 낙하점 `server\tests\gen_test_keys.py`와 `fixtures\test_keys.json`을 복사 |
| 3 | `accounts\client\acct_client.py`, `accounts\client\vectors.json` | 앱에 복사해 넣는 기준 구현: `begin(cfg, switch)`, `finish(cfg, query, cookie, exchange)`, `sign(secret, kind, path, ts, n, body)`, `verify_event(secret, headers, body, seen)`. `vectors.json`은 서명 시험 값이고, 앱 시험도 같은 값을 써서 복사본이 어긋나지 않았는지 확인한다 |
| 4 | `accounts\deploy\install-accounts.sh` | `install-api.sh`와 같은 방식: 폴더(uid 10002, 700), `pepper`와 `pairwise_key`는 없을 때만 생성, `accounts.env`(`GOOGLE_CLIENT_ID`는 `game.env` 값 재사용), 빈 `clients.conf`, compose 블록, 헬스 체크(컨테이너 안, Caddy 거쳐) |
| 5 | `accounts\deploy\add-client.sh`, `accounts\tools\add-client.sh` | 8.1, 8.3. tools 쪽은 ssh로 올려 실행하는 감싸개 |
| 6 | `accounts\tools\deploy.sh` | HEAD만 올리기, Caddy 블록 관리(7.4), 설치 스크립트 실행 |
| 7 | `C:\Users\junys\dev\Owl-player\OwL-server\ops\owl-backup` | `accounts-data` 백업 추가. `fallpoint-data`가 없으면 함께 추가 |
| 8 | `C:\Users\junys\dev\fallpoint\server\fallpoint_api.py` | 9.1 |
| 9 | `fallpoint\server\tests\support.py`, `test_auth_api.py` | 구글 가짜 키 시험을 가짜 중앙 교환 시험으로 바꾼다. events 시험 추가 |
| 10 | `fallpoint\deploy\install-api.sh`, `fallpoint\tools\deploy-api.sh` | `GOOGLE_CLIENT_ID` 대신 `ACCT_PUBLIC`, `ACCT_INTERNAL`, `ACCT_CLIENT_ID`. `acct_secret`이 있어야 `--enable-login`을 받는다. 마지막 안내의 구글 콘솔 단계를 지우고 `add-client.sh` 명령을 보여 준다 |
| 11 | `fallpoint\tools\deploy.sh` | 낙하점 Caddy 블록에 events 404와 `Referrer-Policy no-referrer` |
| 12 | `fallpoint\src\account.js` | 5.9 실패 사유 문구, "다른 계정으로 로그인"(`/api/auth/start?switch=1`), "계정 관리" 링크(`https://accounts.aovob7.duckdns.org/`). 넣을 화면 위치는 확인 필요 |
| 13 | `fallpoint\docs\ACCOUNT_DESIGN.md` | 0, 5, 7, 8장을 이 문서에 맞게 고친다 |
| 14 | `C:\Users\junys\dev\lw-daily-server\server\game_api.py`, `server\tests\` | 9.2. 연결부 나누기 커밋, 중앙 모드, 다시 잇기와 스키마, events 순서 |
| 15 | `lw-daily-server\deploy\install-game.sh`, `deploy\README.md` | `--auth google|central` 인자(`game.env`의 `AUTH_MODE`), 중앙 모드는 `acct_secret`이 있어야 켜짐. game Caddy 블록은 이미 있으면 건드리지 않으므로 events 404 줄은 OwL-server `Caddyfile`의 game 블록에 함께 더한다 |
| 16 | 등불지기 클라이언트 계정 화면(파일 위치 확인 필요), `lw-daily-server\DESIGN-ACCOUNT.md` | 5.9 문구, 다른 계정, 계정 관리 링크. 설계 문서 4장 갱신 |

커밋은 위 작업 단위로 나눈다. 중앙과 각 앱의 버전은 레포마다 따로 매긴다.

---

## 11. 시험과 합격 기준

### 11.1 중앙 단위 시험 (`python -m unittest`, 표준 라이브러리만)
- authorize: 모르는 `client_id`, `redirect_uri` 변형(끝 슬래시, 대문자, 쿼리 추가, `http://`, 다른 하위 도메인, `%2F` 인코딩)은 모두 400이고 `Location` 헤더가 없다.
- PKCE 없음, `plain`, 길이 틀림, `state` 없음은 `redirect_uri?error=invalid_request&state=..`.
- 세션 없음: 구글로 302, `pending` 행 생성, 로그인 쿠키 발급. 가짜 키로 만든 구글 토큰 콜백 뒤 앱 주소로 303, `state` 그대로, 중앙 세션 쿠키 발급.
- 세션 있음: 구글 없이 바로 코드. `prompt=login`이면 구글로 간다.
- `legacy` 앱 첫 연결은 세션이 있어도 구글로 가고 교환 응답에 `legacy_google_sub`가 있다. 두 번째는 바로 코드이고 그 칸이 없다. 교환 뒤 DB의 `codes.legacy_sub`가 비어 있다.
- token: 서명 틀림, 다른 앱의 비밀, `ts` 301초 차이, `redirect_uri` 다름, verifier 틀림, 61초 지남, 두 번째 사용은 모두 실패한다. 정상은 한 번만 성공한다. 응답 서명이 요청의 `n`에 묶여 있다.
- pairwise: 같은 사용자가 두 앱에서 다른 `sub`를 받는다. 같은 앱에서는 재시작 뒤와 DB를 지운 뒤에도(pepper와 키가 같으면) 같은 `sub`다.
- 삭제: 연결된 앱 수만큼 `outbox` 행이 생기고 사용자 행이 지워진다. 가짜 앱이 500을 주면 다음 시도 시각이 잡히고, 200이면 행이 지워진다.
- 중앙 POST의 `Origin` 검사, 요청 제한, `clients.conf`에 틀린 줄이 있으면 시작 실패.
- 로그 출력에 `sub`, 코드, 쿠키 값, IP가 없다(시험 중 로그를 모아 문자열 검사).

### 11.2 앱 시험
- 낙하점과 등불지기: 콜백 `state` 불일치, 쿠키 없음, `error=access_denied`, 교환 실패, 응답 서명 틀림이 모두 정해진 `r=` 코드로 끝나고 사용자나 세션을 만들지 않는다.
- events: 서명 틀림 401, 같은 `n` 두 번째 거부, `delete`가 사용자와 저장을 지움, 없는 사용자도 200.
- 등불지기: 옛 `sub_hash` 사용자가 `legacy_google_sub`로 이어지고 닉네임, 기록, 성장 요소가 그대로다. 새 행이 이미 있으면 옛 행을 건드리지 않는다. `AUTH_MODE=google`에서 기존 시험이 모두 통과하고, 이어진 사용자도 `old_sub_hash`로 들어온다.
- 서명 함수가 `accounts\client\vectors.json`의 값과 같다.

### 11.3 로컬 통합 시험 (Chrome 없이 curl 쿠키 파일로)
중앙 `--dev`(포트 8090, `/dev/login`)와 낙하점 `--dev`(8080, 중앙 주소를 `http://localhost:8090`으로)를 띄우고 `curl -c/-b`로 start, authorize, dev 로그인, callback, `/api/me` 200까지 확인한다. 같은 쿠키 파일로 두 번째 앱 역할의 서버(다른 포트, 다른 `client_id`)에 로그인하면 중앙 화면 없이 끝나는지 본다.

### 11.4 서버 합격 기준
- `https://accounts.aovob7.duckdns.org/health`가 `{"ok":true}`이고 `clients`에 `fallpoint`, `game`이 있다.
- 휴대폰(iOS Safari, Android Chrome)과 PC에서 낙하점 로그인이 되고 저장 동기화가 동작한다.
- 같은 브라우저에서 등불지기 "로그인"이 첫 연결의 구글 선택 한 번 뒤부터는 화면 없이 끝난다.
- 기존 등불지기 사용자가 다시 로그인한 뒤 닉네임, 기록, 순위가 그대로다. 이미 로그인되어 있던 기기는 아무 변화가 없다.
- `docker stats`에서 `accounts` 메모리가 40MB 이하다.
- 중앙 컨테이너를 멈춰도 두 게임은 이미 로그인된 상태로 계속 동작하고, 로그인 버튼만 실패 안내를 보인다.
- 중앙에서 계정을 지우면 두 게임 모두에서 그 사용자의 데이터가 사라진다(`stats` 사용자 수로 확인).

---

## 12. 사용자가 할 일

1. 구글 클라우드 콘솔 > API 및 서비스 > 사용자 인증 정보 > 지금 게임에 쓰는 OAuth 2.0 웹 클라이언트 ID를 연다. 새 클라이언트는 만들지 않는다.
2. **승인된 리디렉션 URI**에 아래 값을 정확히 더하고 저장한다.
   ```
   https://accounts.aovob7.duckdns.org/google/callback
   ```
3. 승인된 JavaScript 원본에 `https://accounts.aovob7.duckdns.org`를 더해도 된다. 이 리디렉션 방식에는 필요 없다고 보지만 기존 앱도 넣어 두었다(필요 여부 확인 필요).
4. 기존 game, fallpoint 주소는 9장 5단계 전까지 지우지 않는다.
5. 반영까지 몇 분 걸릴 수 있다. 저장 뒤 `https://accounts.aovob7.duckdns.org/`에서 로그인해 확인한다.

같은 클라이언트 ID를 쓰므로 구글 동의 화면의 앱 이름과 승인된 도메인은 그대로다.

---

## 13. 위험 요소와 확인 필요

- **iOS 홈 화면 앱(PWA)**: iOS는 홈 화면 앱마다 쿠키 저장소를 따로 둘 수 있어, 낙하점 PWA와 등불지기 PWA 사이에서 중앙 세션이 공유되지 않을 수 있다(확인 필요). 이 경우 앱마다 구글 선택을 한 번씩 거친다. 로그인 자체는 지금과 같은 수준으로 된다.
- **iOS PWA에서 범위 밖 주소로 이동**: 지금도 `accounts.google.com`으로 나가는 구조라 새로 생기는 위험은 아니다. 돌아올 때 같은 앱 안으로 오는지는 기존 문서처럼 확인 필요.
- **중앙이 단일 장애점**: 중앙이 멈추면 새 로그인이 모두 안 된다. 이미 로그인된 세션은 영향이 없다. 점검(8.7)과 `restart: unless-stopped`로 줄인다.
- **같은 도커망의 다른 컨테이너**: gonic, yubal 같은 외부 이미지가 같은 기본망에 있다. 요청과 응답을 모두 서명하므로 엿보거나 바꿔도 로그인을 위조할 수 없다. 더 줄이려면 `accounts`와 앱만 들어가는 내부 전용 네트워크를 따로 둔다(선택).
- **직접 쓴 보안 코드**: redirect_uri 비교, 코드 1회 처리, 서명 비교(`hmac.compare_digest`), 쿠키 속성을 구현 뒤 리뷰 대상으로 지정한다.
- **되돌리기 기간**: `old_sub_hash`를 지운 뒤(9장 5단계)에는 등불지기를 구글 직접 방식으로 되돌릴 수 없다.
- **낙하점 구글 사용자 수**: 0명이라고 가정했다. 있으면 낙하점 줄에도 `legacy`를 단다(확인 필요).
- **`fallpoint-data` 백업 누락**: `owl-backup`에 보이지 않는다(확인 필요).
- **Authelia, Pocket ID의 구글 위임 지원**: 기억에 기댄 판단이다(확인 필요). 메모리, pairwise, 삭제 전파 요구 때문에 결정은 바뀌지 않는다.
- **DuckDNS 하위의 하위 도메인**: `game.`, `fallpoint.`가 이미 동작하므로 `accounts.`도 같은 IP로 풀린다고 본다. 설치 전에 `nslookup accounts.aovob7.duckdns.org`로 확인한다.
