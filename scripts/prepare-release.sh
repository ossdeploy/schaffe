#!/usr/bin/env bash
# Points deploy/ at the current version and commits that. Publishes nothing: the tag it names at the end does.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -z "$(git status --porcelain)" ] || { echo "Commit or stash your changes first." >&2; exit 1; }
v=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' package.json)
sed -i.bak "s/^app_version = .*/app_version = \"v$v\"/" deploy/ossdeploy/ossdeploy.toml
sed -i.bak "s/^appVersion: .*/appVersion: \"$v\"/" deploy/ossdeploy/chart/Chart.yaml
sed -i.bak "s|^  image: ghcr.io/ossdeploy/schaffe:.*|  image: ghcr.io/ossdeploy/schaffe:$v|" deploy/ossdeploy/chart/values.yaml deploy/compose.yml
find deploy -name '*.bak' -delete
scripts/check-version.sh "v$v" > /dev/null
git commit -qam "chore: release $v"
echo "Ready. This publishes the image: git push && git tag v$v && git push origin v$v"
