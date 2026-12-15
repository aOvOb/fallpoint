#!/usr/bin/env bash
# 낙하점 협동 중계 서버(fallpoint-relay) 설치와 갱신. 서버에서 실행한다. 여러 번 실행해도 안전하다(멀티플레이 설계 1.7, 5장 6단계).
#
#   bash install-relay.sh [--yes]
#
# 권한이 필요한 일은 sudo -n 으로 한다(비밀번호를 묻지 않는다). root로 실행해도 된다.
# relay.mjs, netcode.js, mproto.js 는 이 스크립트와 같은 폴더에 있어야 한다. tools/deploy-relay.sh 가 올려서 실행한다.
#
# 하는 일(순서대로)
#   1. 폴더: /srv/stack/fallpoint-relay/server(relay.mjs), /srv/stack/fallpoint-relay/src(netcode.js, mproto.js), package.json(type: module)
#   2. 코드가 바뀌었고 원정 중인 방이 있으면 방 수를 보여 주고 확인을 받는다(--yes 면 묻지 않는다). 다시 띄우면 진행 중인 방은 사라진다.
#   3. 코드 두기(바뀐 때만, 옛 코드는 백업)
#   4. docker-compose.yml 에 fallpoint-relay 서비스가 없으면 그 블록만 덧붙이기(백업 후, 검사 후)
#   5. 컨테이너 올리기(코드가 바뀌면 다시 시작), 컨테이너 안에서 /mp/health 확인
#   6. Caddy를 거쳐 https://fallpoint.aovob7.duckdns.org/mp/health 확인. Caddy 블록이 아직 없으면 넣을 블록을 보여 주고 끝낸다
#
# 이미지는 공식 node:22-alpine 을 그대로 쓰고 코드를 읽기 전용으로 붙인다(이미지 빌드, npm 설치 없음).
# Caddyfile 은 건드리지 않는다. fallpoint 사이트 블록은 tools/deploy.sh 가 관리한다(넣을 블록은 deploy/caddy-relay.snippet).
# 다른 서비스는 멈추거나 다시 만들지 않는다. 상태는 메모리에만 있어 데이터 폴더가 없다.
# 환경 변수(시험용): PREFIX(가짜 루트 폴더), HEALTH_SLEEP(재시도 간격 초)
set -euo pipefail
umask 022

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
SELF=$HERE/$(basename "${BASH_SOURCE[0]}")
PREFIX=${PREFIX:-}
STACK=$PREFIX/srv/stack
CODE=$STACK/fallpoint-relay
COMPOSE=$STACK/docker-compose.yml
BACKUPS=$STACK/backups
SERVICE=fallpoint-relay
DOMAIN=fallpoint.aovob7.duckdns.org
HEALTH_URL=https://$DOMAIN/mp/health
HEALTH_SLEEP=${HEALTH_SLEEP:-5}
FILES=(server/relay.mjs src/netcode.js src/mproto.js)

say() { printf '== %s\n' "$*"; }
die() { printf '오류: %s\n' "$*" >&2; exit 1; }

if [ -n "$PREFIX" ] || [ "$(id -u)" = 0 ]; then SUDO=(); else SUDO=(sudo -n); fi
run_root() { "${SUDO[@]}" "$@"; }

YES=0
while [ $# -gt 0 ]; do
  case $1 in
    --yes) YES=1; shift ;;
    -h | --help)
      awk 'NR > 1 { if ($0 !~ /^#/) exit; sub(/^# ?/, ""); print }' "$SELF"
      exit 0
      ;;
    *) die "알 수 없는 인자: $1" ;;
  esac
done

command -v docker > /dev/null || die "docker가 없습니다."
command -v curl > /dev/null || die "curl이 없습니다."
if [ "${#SUDO[@]}" -gt 0 ]; then
  sudo -n true 2> /dev/null || die "sudo -n 이 비밀번호를 요구합니다. 비밀번호 없이 sudo가 되는 계정으로 실행하세요."
fi
if [ -n "$PREFIX" ]; then DOCKER=(docker); else DOCKER=(sudo -n docker); fi
dc() { "${DOCKER[@]}" compose -f "$COMPOSE" "$@"; }
[ -f "$COMPOSE" ] || die "$COMPOSE 가 없습니다. 서버 구성이 먼저 필요합니다."
for f in relay.mjs netcode.js mproto.js; do
  [ -f "$HERE/$f" ] || die "$f 를 찾지 못했습니다(이 스크립트와 같은 폴더)."
done

TMPFILES=()
cleanup() { if [ "${#TMPFILES[@]}" -gt 0 ]; then rm -f -- "${TMPFILES[@]}"; fi; }
trap cleanup EXIT
stamp=$(date +%Y%m%d-%H%M%S)
BK=$BACKUPS/fallpoint-relay-$stamp

# ---------------------------------------------------------------- 1. 폴더
say "폴더"
run_root install -d -m 755 "$CODE" "$CODE/server" "$CODE/src"
PKG='{"type":"module","private":true}'
if [ ! -f "$CODE/package.json" ] || [ "$(cat "$CODE/package.json")" != "$PKG" ]; then
  tmp=$(mktemp); TMPFILES+=("$tmp")
  printf '%s\n' "$PKG" > "$tmp"
  run_root install -m 644 "$tmp" "$CODE/package.json"
fi

# ---------------------------------------------------------------- 2. 바뀐 코드와 열린 방
CHANGED=0
for f in "${FILES[@]}"; do
  if ! cmp -s "$HERE/$(basename "$f")" "$CODE/$f" 2> /dev/null; then CHANGED=1; fi
done
EXISTED=$(dc ps -q "$SERVICE" 2> /dev/null || true)
if [ "$CHANGED" = 1 ] && [ -n "$EXISTED" ]; then
  health=$(dc exec -T "$SERVICE" node -e 'fetch("http://127.0.0.1:8081/mp/health").then((r) => r.text()).then((t) => console.log(t)).catch(() => console.log("{}"))' 2> /dev/null || echo '{}')
  running=$(printf '%s' "$health" | sed -n 's/.*"running":\([0-9]*\).*/\1/p')
  rooms=$(printf '%s' "$health" | sed -n 's/.*"rooms":\([0-9]*\).*/\1/p')
  echo "지금 열린 방 ${rooms:-?}개, 원정 중 ${running:-?}개"
  if [ "${running:-0}" != 0 ] && [ "$YES" != 1 ]; then
    printf '다시 띄우면 원정 중인 방이 끊깁니다(주운 장비는 각자 남습니다). 계속할까요? [y/N] '
    read -r ans
    case $ans in y | Y) ;; *) die "그만두었습니다. 방이 비었을 때 다시 실행하세요." ;; esac
  fi
fi

# ---------------------------------------------------------------- 3. 코드
say "코드"
if [ "$CHANGED" = 1 ]; then
  for f in "${FILES[@]}"; do
    if [ -f "$CODE/$f" ]; then
      run_root mkdir -p "$BK/$(dirname "$f")"
      run_root cp -a "$CODE/$f" "$BK/$f"
    fi
    run_root install -m 644 "$HERE/$(basename "$f")" "$CODE/$f.new"
    run_root mv -f "$CODE/$f.new" "$CODE/$f"
  done
  echo "코드 갱신(옛 코드: $BK)"
else
  echo "코드 변경 없음"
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
  fallpoint-relay:
    # 낙하점 협동 중계 서버(WebSocket /mp/ws). 이미지는 빌드하지 않고 코드를 읽기 전용으로 붙인다.
    # 코드 /srv/stack/fallpoint-relay(server/relay.mjs, src/netcode.js, src/mproto.js). 상태는 메모리에만 있다.
    # 설치와 갱신은 낙하점 레포 deploy/install-relay.sh 가 한다.
    image: node:22-alpine
    restart: unless-stopped
    user: "10002:10002"
    command: ["node", "/app/server/relay.mjs"]
    environment:
      TZ: Asia/Seoul
      RELAY_HOST: 0.0.0.0
      RELAY_PORT: "8081"
      RELAY_ORIGINS: https://fallpoint.aovob7.duckdns.org
      RELAY_TRUST_PROXY: "1"
    expose:
      - "8081"
    volumes:
      - ./fallpoint-relay:/app:ro
    mem_limit: 96m
    read_only: true
    tmpfs:
      - /tmp
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true
    pids_limit: 64
EOF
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
  run_root tee "$COMPOSE" < "$new" > /dev/null
  echo "compose에 $SERVICE 서비스를 덧붙였습니다. 원본 백업: $BK/docker-compose.yml"
fi

# ---------------------------------------------------------------- 5. 컨테이너와 헬스 체크
say "$SERVICE 컨테이너"
if [ "$CHANGED" = 1 ] && [ -n "$EXISTED" ]; then
  dc up -d "$SERVICE"
  dc restart "$SERVICE"
else
  dc up -d "$SERVICE"
fi
say "서버 헬스 체크(컨테이너 안)"
ok=0
for _ in $(seq 1 12); do
  if body=$(dc exec -T "$SERVICE" node -e 'fetch("http://127.0.0.1:8081/mp/health").then((r) => r.text()).then((t) => console.log(t))' 2> /dev/null) \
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
if body=$(curl -fsS --max-time 10 --resolve "$DOMAIN:443:127.0.0.1" "$HEALTH_URL" 2> /dev/null) && [[ $body == *'"ok":true'* ]]; then
  echo "응답: $body"
  say "완료"
  exit 0
fi
cat <<EOF
$HEALTH_URL 이 아직 응답하지 않습니다. Caddy의 fallpoint 사이트 블록에 /mp/* 프록시가 없으면 넣어야 합니다.
넣을 블록(레포의 deploy/caddy-relay.snippet, /api/* 블록 앞에):

	handle /mp/* {
		reverse_proxy fallpoint-relay:8081 {
			header_up X-Real-IP {remote_host}
			stream_close_delay 5m
		}
	}

Caddy 2.7보다 오래된 판이면 stream_close_delay 줄을 뺍니다(버전 확인: sudo docker exec caddy caddy version).
블록을 넣은 뒤 이 스크립트를 다시 실행하면 바깥 경로를 확인합니다.
EOF
