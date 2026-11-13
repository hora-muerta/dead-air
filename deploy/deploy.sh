#!/usr/bin/env bash
# Builds Replay Mode and uploads ONLY the static bundle to the public VPS.
# usage: DEPLOY_HOST=user@host deploy/deploy.sh      (no host is hard-coded in the repo)
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DEPLOY_HOST:?set DEPLOY_HOST=user@host}"
DEPLOY_PATH="${DEPLOY_PATH:-/srv/deadair}"
npm run build:replay
# Refuse to ship anything that looks like a secret.
if grep -rEq '(sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|BEGIN (RSA|OPENSSH) PRIVATE KEY|GUIDE_API_KEY=)' dist; then
  echo "refusing to deploy: secret-like string in dist/" >&2; exit 1
fi
[ ! -e dist/spike ] || { echo "refusing to deploy: dev pages in dist/spike" >&2; exit 1; }
rsync -az --delete dist/ "$DEPLOY_HOST:$DEPLOY_PATH/"
echo "deployed to $DEPLOY_HOST:$DEPLOY_PATH"
