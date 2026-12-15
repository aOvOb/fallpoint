#!/usr/bin/env bash
# 낙하점 협동 중계 서버를 OCI 서버에 설치하거나 갱신한다(멀티플레이 설계 5장 6단계). 사용법: bash tools/deploy-relay.sh [--yes]
# 커밋된 HEAD의 server/relay.mjs, src/netcode.js, src/mproto.js, deploy/install-relay.sh 만 올려서(git archive) 서버에서 실행한다.
# 원정 중인 방이 있으면 install-relay.sh 가 방 수를 보여 주고 확인을 받는다(--yes 면 묻지 않는다).
# Caddyfile 은 tools/deploy.sh 가 관리하므로 이 스크립트는 건드리지 않는다. 넣을 블록은 deploy/caddy-relay.snippet.
set -euo pipefail

HOST="ubuntu@129.225.140.80"
KEY="$HOME/.ssh/oci-owl.key"

cd "$(dirname "$0")/.."
D="/tmp/fallpoint-relay-install.$$"
git -c core.autocrlf=false -c core.eol=lf archive --format=tar.gz HEAD server/relay.mjs src/netcode.js src/mproto.js deploy/install-relay.sh | ssh -i "$KEY" "$HOST" \
  "set -e; mkdir -p $D && tar xzf - -C $D && cp $D/server/relay.mjs $D/src/netcode.js $D/src/mproto.js $D/deploy/"
# -t: 열린 방 확인 질문에 답할 수 있게 터미널을 붙인다
ssh -t -i "$KEY" "$HOST" "bash $D/deploy/install-relay.sh $*; rc=\$?; rm -rf $D; exit \$rc"
