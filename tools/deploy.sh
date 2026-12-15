#!/usr/bin/env bash
# 낙하점을 OCI 서버에 올린다. 사용법: bash tools/deploy.sh
# 1) index.html과 src/를 /srv/owl-web/fallpoint/releases/<버전>에 올린다.
# 2) current 링크를 새 판으로 한 번에 바꾼다.
# 3) Caddyfile의 fallpoint 사이트 블록을 아래 내용으로 맞추고(다르면 백업 뒤 교체), 검사 뒤 Caddy를 다시 읽힌다.
#    작업 폴더가 아니라 커밋된 HEAD만 올린다(다른 작업의 미커밋 변경이 섞이지 않게).
set -euo pipefail

HOST="ubuntu@129.225.140.80"
KEY="$HOME/.ssh/oci-owl.key"
DOMAIN="fallpoint.aovob7.duckdns.org"
ROOT="/srv/owl-web/fallpoint"

cd "$(dirname "$0")/.."
VER="$(date +%Y%m%d-%H%M%S)-$(git rev-parse --short HEAD 2>/dev/null || echo local)"
echo "[1/3] 파일 올리기: $VER"
# /srv/owl-web은 root 소유라 처음 한 번만 sudo로 폴더를 만들고 ubuntu에게 넘긴다.
ssh -i "$KEY" "$HOST" 'set -e; R='"$ROOT"'; if [ ! -w "$R" ]; then sudo -n mkdir -p "$R" && sudo -n chown "$(id -u):$(id -g)" "$R"; fi'
# sw.js의 __VERSION__을 판 이름으로 바꿔 판마다 서비스 워커 저장소 이름이 달라지게 한다.
git -c core.autocrlf=false -c core.eol=lf archive --format=tar.gz HEAD index.html apple-touch-icon.png manifest.webmanifest sw.js icons src | ssh -i "$KEY" "$HOST" \
  "set -e; mkdir -p $ROOT/releases/$VER && tar xzf - -C $ROOT/releases/$VER && sed -i 's/__VERSION__/$VER/' $ROOT/releases/$VER/sw.js"

echo "[2/3] current 전환, 오래된 판 정리(최근 5개 유지)"
ssh -i "$KEY" "$HOST" "set -e; cd $ROOT; ln -sfn releases/$VER current.tmp && mv -Tf current.tmp current;
  ls -1dt releases/* | tail -n +6 | xargs -r rm -rf; readlink current"

echo "[3/3] Caddy 설정 확인"
# 사이트 블록은 이 스크립트가 관리한다. /api는 fallpoint-api 컨테이너(로그인, 저장 동기화)로 보낸다.
# 컨테이너가 아직 없으면 /api만 502가 나고 게임은 게스트로 동작한다.
BLOCK="$(cat <<CADDY
$DOMAIN {
	encode zstd gzip
	header {
		X-Content-Type-Options nosniff
		Referrer-Policy no-referrer
	}
	# 중앙 계정 서비스가 도커 내부망으로만 부르는 경로라 바깥에서는 막는다.
	handle /api/auth/events {
		respond 404
	}
	# 협동 중계 서버(tools/deploy-relay.sh 로 설치). 컨테이너가 없으면 /mp만 502가 나고 혼자 하기는 그대로 된다.
	handle /mp/* {
		reverse_proxy fallpoint-relay:8081 {
			header_up X-Real-IP {remote_host}
			stream_close_delay 5m
		}
	}
	handle /api/* {
		reverse_proxy fallpoint-api:8080 {
			header_up X-Real-IP {remote_host}
		}
	}
	handle {
		root * $ROOT/current
		@nocache path / /index.html /src/* /sw.js /manifest.webmanifest
		header @nocache Cache-Control "no-cache"
		@manifest path *.webmanifest
		header @manifest Content-Type "application/manifest+json"
		file_server
	}
}
CADDY
)"
echo "$BLOCK" | ssh -i "$KEY" "$HOST" "cat > /tmp/fallpoint.caddy"
ssh -i "$KEY" "$HOST" "bash -s" <<EOF
set -e
cd /srv/stack
# 지금 블록(도메인 줄부터 첫 '}' 줄까지)을 빼고 새 블록을 붙인 판을 만든다.
awk -v d="$DOMAIN {" '\$0==d{skip=1} !skip{print} skip&&\$0=="}"{skip=0}' Caddyfile > /tmp/Caddyfile.new
cat /tmp/fallpoint.caddy >> /tmp/Caddyfile.new
if cmp -s Caddyfile /tmp/Caddyfile.new; then
  echo "사이트 블록 그대로"
else
  B=Caddyfile.bak-\$(date +%Y%m%d%H%M%S)
  sudo -n cp Caddyfile "\$B"
  sudo -n tee Caddyfile >/dev/null < /tmp/Caddyfile.new
  echo "사이트 블록 갱신함 (백업 \$B)"
fi
D="docker"; docker ps >/dev/null 2>&1 || D="sudo -n docker"
C=\$(\$D ps --format '{{.Names}}' | grep -i caddy | head -n1)
if ! \$D exec "\$C" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile; then
  [ -n "\${B:-}" ] && sudo -n cp "\$B" Caddyfile && echo "검사 실패: 백업으로 되돌림"
  exit 1
fi
\$D exec "\$C" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
\$D exec "\$C" ls $ROOT/current/index.html
EOF

echo "완료: https://$DOMAIN/"
