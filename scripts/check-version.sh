#!/usr/bin/env bash
# The code must agree with package.json, and the files in deploy/ with each other: they name the last published version.
# With a git tag, everything must agree with the tag:   scripts/check-version.sh [v0.1.0]
# A chart that names an image which was never published would only fail at the customer.
set -euo pipefail
cd "$(dirname "$0")/.."
v=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' package.json)
published=$(sed -n 's/^appVersion: "\(.*\)"$/\1/p' deploy/ossdeploy/chart/Chart.yaml)
rc=0
expect() { grep -qxF -- "$2" "$1" || { echo "$1: expected the line: $2" >&2; rc=1; }; }
expect packages/backend/src/plugins/openapi.ts "        version: '$v',"
expect packages/mcp/src/server.ts "export const SERVER_VERSION = '$v';"
grep -qF "## $v (" CHANGELOG.md || { echo "CHANGELOG.md: no entry for $v" >&2; rc=1; }
expect deploy/ossdeploy/ossdeploy.toml "app_version = \"v$published\""
expect deploy/ossdeploy/chart/values.yaml "  image: ghcr.io/ossdeploy/schaffe:$published"
expect deploy/compose.yml "  image: ghcr.io/ossdeploy/schaffe:$published"
if [ -n "${1:-}" ]; then
  [ "$1" = "v$v" ] || { echo "tag $1, but package.json says $v" >&2; rc=1; }
  [ "$1" = "v$published" ] || { echo "tag $1, but deploy/ says $published: run pnpm release:prepare" >&2; rc=1; }
fi
[ $rc = 0 ] && echo "$v"
exit $rc
