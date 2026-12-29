#!/usr/bin/env bash
# Every file that names the release must agree with package.json, and with the git tag if one is given:
#   scripts/check-version.sh [v0.1.0]
# A chart that names an image which was never published would only fail at the customer.
set -euo pipefail
cd "$(dirname "$0")/.."
v=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' package.json)
rc=0
expect() { grep -qxF -- "$2" "$1" || { echo "$1: expected the line: $2" >&2; rc=1; }; }
expect deploy/ossdeploy/ossdeploy.toml "app_version = \"v$v\""
expect deploy/ossdeploy/chart/Chart.yaml "appVersion: \"$v\""
expect deploy/ossdeploy/chart/values.yaml "  image: ghcr.io/ossdeploy/schaffe:$v"
expect packages/backend/src/plugins/openapi.ts "        version: '$v',"
expect packages/mcp/src/server.ts "export const SERVER_VERSION = '$v';"
expect deploy/compose.yml "  image: ghcr.io/ossdeploy/schaffe:$v"
if [ -n "${1:-}" ] && [ "$1" != "v$v" ]; then echo "tag $1, but package.json says $v" >&2; rc=1; fi
[ $rc = 0 ] && echo "$v"
exit $rc
