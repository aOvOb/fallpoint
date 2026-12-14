#!/usr/bin/env bash
# GitHub Actions 자동 배포를 준비한다(처음 한 번, 또는 배포 키를 바꿀 때). 사용법: bash tools/setup-actions-deploy.sh
# 1) 배포 전용 키를 새로 만든다(개인키는 GitHub 시크릿에만 넣고 이 컴퓨터에서는 지운다).
# 2) 서버에 deploy/fallpoint-deploy를 설치하고, 공개키를 command= 제한과 함께 authorized_keys에 넣는다.
#    예전 낙하점 배포 키 줄은 지운다. 이 키로는 셸을 열 수 없고 판 올리기만 된다.
# 3) 시크릿 DEPLOY_SSH_KEY, DEPLOY_HOST, DEPLOY_KNOWN_HOSTS를 gh로 넣는다.
set -euo pipefail

HOST_IP="129.225.140.80"
HOST="ubuntu@$HOST_IP"
KEY="$HOME/.ssh/oci-owl.key"
REPO="aOvOb/fallpoint"
MARK="fallpoint-actions-deploy"

cd "$(dirname "$0")/.."
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "[1/3] 배포 키 만들기"
ssh-keygen -q -t ed25519 -N "" -C "$MARK" -f "$WORK/k"
PUB="$(cat "$WORK/k.pub")"
LINE="command=\"/usr/local/sbin/fallpoint-deploy\",no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding $PUB"

echo "[2/3] 서버에 게이트 설치와 키 등록"
ssh -i "$KEY" "$HOST" "cat > /tmp/fallpoint-deploy" < deploy/fallpoint-deploy
ssh -i "$KEY" "$HOST" "bash -s" <<EOF
set -e
sudo -n install -m 755 -o root -g root /tmp/fallpoint-deploy /usr/local/sbin/fallpoint-deploy
rm -f /tmp/fallpoint-deploy
R=/srv/owl-web/fallpoint
[ -w "\$R" ] || { sudo -n mkdir -p "\$R" && sudo -n chown "\$(id -u):\$(id -g)" "\$R"; }
mkdir -p "\$R/releases"
A=~/.ssh/authorized_keys
cp "\$A" "\$A.bak-\$(date +%Y%m%d%H%M%S)"
grep -v " $MARK\$" "\$A" > "\$A.new" || true
echo '$LINE' >> "\$A.new"
chmod 600 "\$A.new" && mv "\$A.new" "\$A"
grep -c " $MARK\$" "\$A"
EOF

echo "[3/3] GitHub 시크릿 넣기"
gh secret set DEPLOY_SSH_KEY -R "$REPO" < "$WORK/k"
printf '%s' "$HOST_IP" | gh secret set DEPLOY_HOST -R "$REPO"
ssh-keyscan -T 10 -t ed25519 "$HOST_IP" 2>/dev/null | gh secret set DEPLOY_KNOWN_HOSTS -R "$REPO"
gh secret list -R "$REPO"
echo "완료: 개인키는 시크릿에만 있고 이 컴퓨터에서는 지웠습니다."
