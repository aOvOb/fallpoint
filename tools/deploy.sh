#!/usr/bin/env bash
# 낙하점을 OCI 서버에 올린다. 사용법: bash tools/deploy.sh
# 1) index.html과 src/를 /srv/owl-web/fallpoint/releases/<버전>에 올린다.
# 2) current 링크를 새 판으로 한 번에 바꾼다.
# 3) Caddyfile에 fallpoint 사이트가 없으면 추가하고, 검사 뒤 Caddy를 다시 읽힌다.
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
tar czf - index.html manifest.webmanifest sw.js icons src | ssh -i "$KEY" "$HOST" \
  "set -e; mkdir -p $ROOT/releases/$VER && tar xzf - -C $ROOT/releases/$VER && sed -i 's/__VERSION__/$VER/' $ROOT/releases/$VER/sw.js"

echo "[2/3] current 전환, 오래된 판 정리(최근 5개 유지)"
ssh -i "$KEY" "$HOST" "set -e; cd $ROOT; ln -sfn releases/$VER current.tmp && mv -Tf current.tmp current;
  ls -1dt releases/* | tail -n +6 | xargs -r rm -rf; readlink current"

echo "[3/3] Caddy 설정 확인"
ssh -i "$KEY" "$HOST" "bash -s" <<EOF
set -e
cd /srv/stack
if ! grep -q '^$DOMAIN ' Caddyfile; then
  sudo -n cp Caddyfile Caddyfile.bak-\$(date +%Y%m%d%H%M)
  sudo -n tee -a Caddyfile >/dev/null <<'CADDY'

$DOMAIN {
	encode zstd gzip
	header {
		X-Content-Type-Options nosniff
	}
	handle {
		root * $ROOT/current
		@nocache path / /index.html /src/*
		header @nocache Cache-Control "no-cache"
		file_server
	}
}
CADDY
  echo "사이트 블록 추가함"
else
  echo "사이트 블록 이미 있음"
fi
D="docker"; docker ps >/dev/null 2>&1 || D="sudo -n docker"
C=\$(\$D ps --format '{{.Names}}' | grep -i caddy | head -n1)
\$D exec "\$C" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
\$D exec "\$C" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
\$D exec "\$C" ls $ROOT/current/index.html
EOF

echo "완료: https://$DOMAIN/"
