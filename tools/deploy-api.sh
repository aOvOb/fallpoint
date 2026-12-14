#!/usr/bin/env bash
# 낙하점 계정 서버를 OCI 서버에 설치하거나 갱신한다. 사용법: bash tools/deploy-api.sh [--client-id <ID>.apps.googleusercontent.com]
#   [--enable-login | --disable-login] [--auth-mode google | central]   (인자는 install-api.sh 로 그대로 넘어간다)
# 커밋된 HEAD의 server/fallpoint_api.py 와 deploy/install-api.sh 만 올려서(git archive) 서버에서 실행한다.
# Caddyfile 은 tools/deploy.sh 가 관리하므로 이 스크립트는 건드리지 않는다.
set -euo pipefail

HOST="ubuntu@129.225.140.80"
KEY="$HOME/.ssh/oci-owl.key"

cd "$(dirname "$0")/.."
D="/tmp/fallpoint-api-install.$$"
git -c core.autocrlf=false -c core.eol=lf archive --format=tar.gz HEAD server/fallpoint_api.py deploy/install-api.sh | ssh -i "$KEY" "$HOST" \
  "set -e; mkdir -p $D && tar xzf - -C $D && cp $D/server/fallpoint_api.py $D/deploy/fallpoint_api.py"
# 인자는 그대로 넘긴다(공백이 없는 값만 쓴다).
ssh -i "$KEY" "$HOST" "bash $D/deploy/install-api.sh $*; rc=\$?; rm -rf $D; exit \$rc"
