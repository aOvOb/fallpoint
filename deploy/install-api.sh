#!/usr/bin/env bash
# 낙하점 계정 서버(fallpoint-api) 설치와 갱신. 서버에서 실행한다. 여러 번 실행해도 안전하다.
#
#   bash install-api.sh [--client-id <ID>.apps.googleusercontent.com] [--enable-login | --disable-login]
#                       [--auth-mode google | central]
#
# 권한이 필요한 일은 sudo -n 으로 한다(비밀번호를 묻지 않는다). root로 실행해도 된다.
# fallpoint_api.py 는 이 스크립트와 같은 폴더(또는 ../server/)에 있어야 한다. tools/deploy-api.sh 가 올려서 실행한다.
#
# 하는 일(순서대로)
#   1. 폴더 만들기: /srv/stack/fallpoint-api(코드, 읽기 전용 마운트), /srv/stack/fallpoint-data(DB, pepper)
#   2. /srv/stack/fallpoint.env 만들기: GOOGLE_CLIENT_ID, PUBLIC_ORIGIN, LOGIN_READY
#      --auth-mode central 이면 AUTH_MODE, ACCT_PUBLIC, ACCT_INTERNAL, ACCT_CLIENT_ID 도 적는다(중앙 계정 서비스 사용).
#      기본은 google 이고 그 줄들을 적지 않는다(지금과 똑같이 동작). 한 번 정한 모드는 다음 실행에서도 유지된다.
#      central 모드에서 로그인을 켜려면(--enable-login 또는 LOGIN_READY=1) /srv/stack/fallpoint-data/acct_secret 이 먼저 있어야 한다.
#      그 파일은 accounts 레포의 tools/add-client.sh 가 만든다.
#      LOGIN_READY 는 처음엔 0이다(로그인 단추가 안내만 보여 주고 게임은 그대로 돈다). 구글 콘솔에 주소를 등록한 뒤
#      --enable-login 으로 1로 바꾼다. 한 번 정한 값은 다음 실행에서도 유지된다.
#      GOOGLE_CLIENT_ID 우선순위: --client-id, 이미 적힌 값, /srv/stack/game.env 의 값(다른 게임과 같은 ID 재사용)
#   3. 서버 코드 두기(바뀐 때만)
#   4. docker-compose.yml 에 fallpoint-api 서비스가 없으면 그 블록만 덧붙이기(백업 후, 검사 후)
#   5. 컨테이너 올리기(코드나 env가 바뀌면 다시 시작), 컨테이너 안에서 /api/health 확인
#   6. Caddy를 거쳐 https://fallpoint.aovob7.duckdns.org/api/health 확인
#
# Caddyfile 은 건드리지 않는다. fallpoint 사이트의 /api/* 프록시(fallpoint-api:8080)는 tools/deploy.sh 가 관리한다.
# 이미 있는 비밀값(pepper)과 DB는 건드리지 않는다. 다른 서비스는 멈추거나 다시 만들지 않는다.
# 환경 변수(시험용): PREFIX(가짜 루트 폴더), HEALTH_SLEEP(재시도 간격 초)
set -euo pipefail
umask 022

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
SELF=$HERE/$(basename "${BASH_SOURCE[0]}")
PREFIX=${PREFIX:-}
STACK=$PREFIX/srv/stack
CODE=$STACK/fallpoint-api
DATA=$STACK/fallpoint-data
ENVF=$STACK/fallpoint.env
GAME_ENV=$STACK/game.env
COMPOSE=$STACK/docker-compose.yml
BACKUPS=$STACK/backups
SERVICE=fallpoint-api
API_UID=10001   # compose의 user 와 같은 값. 데이터 폴더 소유자
DOMAIN=fallpoint.aovob7.duckdns.org
ORIGIN=https://$DOMAIN
CALLBACK=$ORIGIN/api/auth/callback
ACCT_PUBLIC=https://accounts.aovob7.duckdns.org
ACCT_INTERNAL=http://accounts:8081
ACCT_CLIENT_ID=fallpoint
HEALTH_URL=$ORIGIN/api/health
HEALTH_SLEEP=${HEALTH_SLEEP:-5}
PLACEHOLDER_ID=not-set-yet

say() { printf '== %s\n' "$*"; }
die() { printf '오류: %s\n' "$*" >&2; exit 1; }

# 가짜 루트(PREFIX)이거나 root면 sudo 없이, 아니면 sudo -n 으로 쓴다.
if [ -n "$PREFIX" ] || [ "$(id -u)" = 0 ]; then SUDO=(); else SUDO=(sudo -n); fi
run_root() { "${SUDO[@]}" "$@"; }
own() { if [ -z "$PREFIX" ]; then run_root chown "$@"; fi; }

command -v docker > /dev/null || die "docker가 없습니다."
command -v curl > /dev/null || die "curl이 없습니다."
if [ "${#SUDO[@]}" -gt 0 ]; then
  sudo -n true 2> /dev/null || die "sudo -n 이 비밀번호를 요구합니다. 비밀번호 없이 sudo가 되는 계정으로 실행하세요."
fi
# compose 검사가 root 전용 env 파일(game.env 등)을 읽어야 해서 실제 서버에서는 늘 sudo로 docker를 부른다.
if [ -n "$PREFIX" ]; then DOCKER=(docker); else DOCKER=(sudo -n docker); fi
dc() { "${DOCKER[@]}" compose -f "$COMPOSE" "$@"; }

[ -f "$COMPOSE" ] || die "$COMPOSE 가 없습니다. OwL 서버 구성이 먼저 필요합니다."
SRC=
for p in "$HERE/fallpoint_api.py" "$HERE/../server/fallpoint_api.py"; do
  if [ -f "$p" ]; then SRC=$p; break; fi
done
[ -n "$SRC" ] || die "fallpoint_api.py 를 찾지 못했습니다(이 스크립트와 같은 폴더 또는 ../server/)."
if [ "$(python3 -c 'print(1)' 2> /dev/null || true)" = 1 ]; then
  python3 -c 'import ast,sys; ast.parse(open(sys.argv[1], encoding="utf-8").read())' "$SRC"     || die "$SRC 문법이 올바르지 않습니다."
fi

# ---------------------------------------------------------------- 인자
CLIENT_ID=
LOGIN_FLAG=
MODE_FLAG=
while [ $# -gt 0 ]; do
  case $1 in
    --client-id)
      [ $# -ge 2 ] || die "--client-id 뒤에 값이 필요합니다."
      CLIENT_ID=$2
      shift 2
      ;;
    --client-id=*)
      CLIENT_ID=${1#*=}
      shift
      ;;
    --auth-mode)
      [ $# -ge 2 ] || die "--auth-mode 뒤에 값이 필요합니다."
      MODE_FLAG=$2
      shift 2
      ;;
    --auth-mode=*)
      MODE_FLAG=${1#*=}
      shift
      ;;
    --enable-login) LOGIN_FLAG=1; shift ;;
    --disable-login) LOGIN_FLAG=0; shift ;;
    -h | --help)
      awk 'NR > 1 { if ($0 !~ /^#/) exit; sub(/^# ?/, ""); print }' "$SELF"
      exit 0
      ;;
    *) die "알 수 없는 인자: $1" ;;
  esac
done
case $MODE_FLAG in
  "" | google | central) ;;
  *) die "--auth-mode 는 google 또는 central 이어야 합니다: $MODE_FLAG" ;;
esac
ID_RE='^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$'
if [ -n "$CLIENT_ID" ]; then
  [[ $CLIENT_ID =~ $ID_RE ]] || die "클라이언트 ID 형식이 아닙니다(...apps.googleusercontent.com): $CLIENT_ID"
fi

TMPFILES=()
cleanup() { if [ "${#TMPFILES[@]}" -gt 0 ]; then rm -f -- "${TMPFILES[@]}"; fi; }
trap cleanup EXIT
stamp=$(date +%Y%m%d-%H%M%S)
BK=$BACKUPS/fallpoint-$stamp

# ---------------------------------------------------------------- 1. 폴더
say "폴더"
run_root install -d -m 755 "$CODE"
if [ -z "$PREFIX" ]; then run_root install -d -m 700 "$DATA"; else mkdir -p "$DATA"; fi   # 가짜 루트(시험)는 권한을 건드리지 않는다
own "$API_UID:$API_UID" "$DATA"

# ---------------------------------------------------------------- 2. env 파일
say "fallpoint.env"
read_id() { # 파일에서 GOOGLE_CLIENT_ID 값을 읽는다(없으면 빈 값)
  if [ -f "$1" ]; then run_root sed -n 's/^GOOGLE_CLIENT_ID=//p' "$1" | tail -n 1 | tr -d '\r'; fi
}
CURRENT_ID=$(read_id "$ENVF")
GAME_ID=$(read_id "$GAME_ENV")
NEW_ID=
SOURCE=
if [ -n "$CLIENT_ID" ]; then
  NEW_ID=$CLIENT_ID; SOURCE="--client-id"
elif [ -n "$CURRENT_ID" ] && [ "$CURRENT_ID" != "$PLACEHOLDER_ID" ]; then
  NEW_ID=$CURRENT_ID; SOURCE="fallpoint.env 에 이미 있던 값"
elif [ -n "$GAME_ID" ] && [[ $GAME_ID =~ $ID_RE ]]; then
  NEW_ID=$GAME_ID; SOURCE="game.env 의 값(다른 게임과 같은 ID 재사용)"
else
  NEW_ID=$PLACEHOLDER_ID; SOURCE="아직 없음"
fi
CURRENT_READY=0
if [ -f "$ENVF" ] && [ "$(run_root sed -n 's/^LOGIN_READY=//p' "$ENVF" | tail -n 1 | tr -d '\r')" = 1 ]; then CURRENT_READY=1; fi
READY=${LOGIN_FLAG:-$CURRENT_READY}
CURRENT_MODE=google
if [ -f "$ENVF" ] && [ "$(run_root sed -n 's/^AUTH_MODE=//p' "$ENVF" | tail -n 1 | tr -d '\r')" = central ]; then CURRENT_MODE=central; fi
MODE=${MODE_FLAG:-$CURRENT_MODE}
if [ "$MODE" = central ]; then
  # 중앙 모드의 로그인은 구글 클라이언트 ID가 아니라 비밀 파일이 있어야 열린다.
  if [ "$READY" = 1 ] && ! run_root test -f "$DATA/acct_secret"; then
    die "central 모드에서 로그인을 켜려면 $DATA/acct_secret 이 먼저 있어야 합니다. accounts 레포에서: bash tools/add-client.sh fallpoint 낙하점 $CALLBACK http://fallpoint-api:8080/api/auth/events --app-data /srv/stack/fallpoint-data --app-uid $API_UID"
  fi
elif [ "$NEW_ID" = "$PLACEHOLDER_ID" ]; then
  READY=0
fi
WANT_ENV=$(printf 'GOOGLE_CLIENT_ID=%s\nPUBLIC_ORIGIN=%s\nLOGIN_READY=%s\n' "$NEW_ID" "$ORIGIN" "$READY")
if [ "$MODE" = central ]; then
  WANT_ENV=$(printf '%s\nAUTH_MODE=central\nACCT_PUBLIC=%s\nACCT_INTERNAL=%s\nACCT_CLIENT_ID=%s\n' "$WANT_ENV" "$ACCT_PUBLIC" "$ACCT_INTERNAL" "$ACCT_CLIENT_ID")
fi
ENV_CHANGED=0
if [ -f "$ENVF" ] && [ "$(run_root cat "$ENVF" | tr -d '\r')" = "$WANT_ENV" ]; then
  echo "fallpoint.env 그대로(GOOGLE_CLIENT_ID: $SOURCE)."
else
  tmp=$(mktemp)
  TMPFILES+=("$tmp")
  printf '%s\n' "$WANT_ENV" > "$tmp"
  # 클라이언트 ID와 공개 주소만 들어 있다(비밀 아님). docker를 일반 계정으로 돌려도 읽도록 644로 둔다.
  run_root install -m 644 "$tmp" "$ENVF"
  echo "fallpoint.env 를 적었습니다(GOOGLE_CLIENT_ID: $SOURCE)."
  if [ -n "$CURRENT_ID" ] || [ -n "$LOGIN_FLAG" ] || [ -n "$MODE_FLAG" ]; then ENV_CHANGED=1; fi
fi

# ---------------------------------------------------------------- 3. 서버 코드
say "서버 코드"
CODE_CHANGED=0
if [ -f "$CODE/fallpoint_api.py" ] && cmp -s "$SRC" "$CODE/fallpoint_api.py"; then
  echo "fallpoint_api.py 변경 없음"
else
  if [ -f "$CODE/fallpoint_api.py" ]; then
    run_root mkdir -p "$BK"
    run_root cp -a "$CODE/fallpoint_api.py" "$BK/fallpoint_api.py"
    echo "옛 서버 코드: $BK/fallpoint_api.py"
  fi
  run_root install -m 644 "$SRC" "$CODE/fallpoint_api.py.new"
  run_root mv -f "$CODE/fallpoint_api.py.new" "$CODE/fallpoint_api.py"
  CODE_CHANGED=1
  echo "fallpoint_api.py 갱신"
fi

# ---------------------------------------------------------------- 4. compose
say "compose"
if grep -q "^  $SERVICE:" "$COMPOSE"; then
  echo "compose에 $SERVICE 서비스가 이미 있습니다."
else
  block=$(mktemp)
  new=$(mktemp)
  TMPFILES+=("$block" "$new")
  cat > "$block" <<'EOF'
  fallpoint-api:
    # 낙하점 계정 API(구글 로그인, 저장 동기화). 이미지는 빌드하지 않고 코드를 읽기 전용으로 마운트한다.
    # 코드 /srv/stack/fallpoint-api, 데이터(fallpoint.db, pepper) /srv/stack/fallpoint-data, 설정 /srv/stack/fallpoint.env.
    # 설치와 갱신은 낙하점 레포 deploy/install-api.sh 가 한다.
    image: python:3.12-alpine
    restart: unless-stopped
    user: "10001:10001"  # 비루트. fallpoint-data 폴더 소유자와 같아야 한다
    command: ["python", "-u", "/app/fallpoint_api.py", "serve"]
    env_file:
      - ./fallpoint.env  # GOOGLE_CLIENT_ID(공개 값), PUBLIC_ORIGIN
    environment:
      TZ: Asia/Seoul
    expose:
      - "8080"
    volumes:
      - ./fallpoint-api:/app:ro
      - ./fallpoint-data:/data
    mem_limit: 64m
    # 격리: 쓰기는 /data 와 /tmp(메모리)만 된다.
    read_only: true
    tmpfs:
      - /tmp
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true
    pids_limit: 64
EOF
  # services 아래 마지막 서비스 뒤(다음 최상위 키 앞)에 블록을 끼운다. 다른 줄은 그대로다.
  awk -v blockfile="$block" '
    function emit(   l) { while ((getline l < blockfile) > 0) print l; close(blockfile); done = 1 }
    /^services:/ { ins = 1 }
    ins && !done && /^[A-Za-z_]/ && !/^services:/ { emit(); print "" }
    { print }
    END { if (!done) { print ""; emit() } }
  ' "$COMPOSE" | tr -d '\r' > "$new"
  grep -q "^  $SERVICE:" "$new" || die "compose에 블록을 넣지 못했습니다(원본은 그대로)."
  if ! check=$("${DOCKER[@]}" compose --project-directory "$STACK" -f "$new" config -q 2>&1); then
    die "블록을 넣은 compose가 올바르지 않습니다(원본은 그대로): $check"
  fi
  run_root mkdir -p "$BK"
  run_root cp -a "$COMPOSE" "$BK/docker-compose.yml"
  # 원래 파일의 소유자와 권한을 유지하려고 내용만 덮어쓴다.
  run_root tee "$COMPOSE" < "$new" > /dev/null
  echo "compose에 $SERVICE 서비스를 덧붙였습니다. 원본 백업: $BK/docker-compose.yml"
fi

# ---------------------------------------------------------------- 5. 컨테이너와 헬스 체크
say "$SERVICE 컨테이너"
EXISTED=$(dc ps -q "$SERVICE" 2> /dev/null || true)
if [ "$ENV_CHANGED" = 1 ]; then
  dc up -d --force-recreate "$SERVICE"
elif [ "$CODE_CHANGED" = 1 ] && [ -n "$EXISTED" ]; then
  dc up -d "$SERVICE"
  dc restart "$SERVICE"
else
  dc up -d "$SERVICE"
fi

say "서버 헬스 체크(컨테이너 안)"
ok=0
for _ in $(seq 1 12); do
  if body=$(dc exec -T "$SERVICE" python -c 'import urllib.request; print(urllib.request.urlopen("http://127.0.0.1:8080/api/health", timeout=5).read().decode())' 2> /dev/null) \
    && [[ $body == *'"ok":true'* ]]; then
    ok=1
    break
  fi
  sleep "$HEALTH_SLEEP"
done
if [ "$ok" != 1 ]; then
  echo "서버 헬스 체크 실패. 컨테이너 로그:" >&2
  dc logs --tail 30 "$SERVICE" >&2 || true
  die "$SERVICE 가 응답하지 않습니다. 옛 코드는 $BK 에 있습니다(있을 때)."
fi
echo "응답: $body"

# ---------------------------------------------------------------- 6. 바깥 경로 헬스 체크
say "헬스 체크 $HEALTH_URL"
# 서버가 자기 공인 IP로 나갔다 돌아오지 않도록 도메인을 127.0.0.1로 풀어 Caddy에 바로 접속한다.
ok=0
for _ in $(seq 1 6); do
  if body=$(curl -fsS --max-time 10 --resolve "$DOMAIN:443:127.0.0.1" "$HEALTH_URL" 2> /dev/null) && [[ $body == *'"ok":true'* ]]; then
    ok=1
    break
  fi
  sleep "$HEALTH_SLEEP"
done
[ "$ok" = 1 ] || die "$HEALTH_URL 이 응답하지 않습니다. 잠시 뒤 같은 명령을 다시 실행해도 됩니다."
echo "응답: $body"

say "완료"
if [ "$MODE" = central ]; then
  if [ "$READY" = 1 ]; then
    echo "로그인: 켜짐(중앙 계정 서비스, LOGIN_READY=1)"
  else
    echo "로그인: 꺼짐(중앙 모드). 단추를 눌러도 안내만 나옵니다."
  fi
  if run_root test -f "$DATA/acct_secret"; then
    echo "acct_secret: 있음"
    [ "$READY" = 1 ] || echo "  켜기: bash tools/deploy-api.sh --enable-login"
  else
    cat <<EOF
acct_secret: 없음. accounts 레포에서 앱을 등록해 비밀을 만든 뒤 로그인을 켭니다.
  bash tools/add-client.sh fallpoint 낙하점 $CALLBACK http://fallpoint-api:8080/api/auth/events --app-data /srv/stack/fallpoint-data --app-uid $API_UID
  bash tools/deploy-api.sh --enable-login
EOF
  fi
  echo "구글 콘솔에는 accounts 쪽 주소(https://accounts.aovob7.duckdns.org/google/callback)만 있으면 됩니다."
  exit 0
fi
if [ "$READY" = 1 ]; then
  echo "구글 로그인: 켜짐(LOGIN_READY=1)"
else
  echo "구글 로그인: 꺼짐. 단추를 눌러도 안내만 나옵니다. 구글 콘솔 설정을 끝낸 뒤 아래 명령으로 켭니다."
  echo "  bash tools/deploy-api.sh --enable-login"
fi
echo "중앙 계정 서비스로 바꾸려면(accounts 설치와 앱 등록 뒤): bash tools/deploy-api.sh --auth-mode central"
if [ "$NEW_ID" = "$PLACEHOLDER_ID" ]; then
  echo "구글 클라이언트 ID가 없어 로그인은 아직 안 됩니다. ID를 받으면:"
  echo "  bash install-api.sh --client-id <ID>.apps.googleusercontent.com"
fi
cat <<EOF

[구글 콘솔에서 할 일] (APIs and Services > Credentials > 사용 중인 OAuth 2.0 웹 클라이언트 ID)
  승인된 JavaScript 원본에 추가:  $ORIGIN
  승인된 리디렉션 URI에 추가:     $CALLBACK
  저장한 뒤 반영까지 몇 분 걸릴 수 있습니다.
EOF
