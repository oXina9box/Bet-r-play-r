#!/usr/bin/env bash
set -euo pipefail
url=${GITLAB_REPO_URL:?}
: "${GITLAB_MIRROR_TOKEN:?}"
[[ "$url" =~ ^https://gitlab\.com/[A-Za-z0-9_./-]+\.git$ ]]
[[ "$GITHUB_REF_NAME" =~ ^(dev|staging|production)$ ]]
[[ "$(git rev-parse HEAD)" = "$GITHUB_SHA" ]]
export GIT_ASKPASS="$(mktemp)" GIT_TERMINAL_PROMPT=0
trap 'rm -f "$GIT_ASKPASS"' EXIT
cat > "$GIT_ASKPASS" <<'ASK'
#!/bin/sh
case "$1" in
  Username*) echo oauth2 ;;
  Password*) printf '%s\n' "$GITLAB_MIRROR_TOKEN" ;;
  *) exit 1 ;;
esac
ASK
chmod 700 "$GIT_ASKPASS"
ref="refs/heads/$GITHUB_REF_NAME"
git push "$url" "$GITHUB_SHA:$ref"
actual=$(git ls-remote --exit-code "$url" "$ref" | cut -f1)
[[ "$actual" = "$GITHUB_SHA" ]]
