#!/usr/bin/env bash
# Takes the pictures for docs/ on a demo company of its own; a running `pnpm mock` is not touched.
#   pnpm screenshots                    all
#   ONLY=people,goals-my pnpm screenshots
#   KEEP=1 pnpm screenshots             leaves the database running, the next start is faster
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$PWD/node_modules/.bin:$PATH"
export SCHAFFE_STACK=schaffe-screenshots SCHAFFE_PORTS=676
# must not be in the future: sessions end by the clock of the database
export SCREENSHOT_DAY=2026-12-15
export COMPOSE_FILE=docker-compose.yml:docker-compose.screenshots.yml
with() { scripts/with-mock.sh "$@"; }
log=$(mktemp -d)
cleanup() {
  for pid in $(jobs -p); do kill -- "-$pid" 2>/dev/null || true; done # the whole group: tsx and pnpm leave their child behind
  [ -n "${KEEP:-}" ] || with pnpm -s with-env:root docker compose down -v > "$log/down.log" 2>&1 || true
}
trap cleanup EXIT

if [ -z "$(docker ps -q -f name=^schaffe-screenshots-postgres$)" ]; then
  with pnpm mock:db > "$log/db.log" 2>&1 || { tail -n 30 "$log/db.log" >&2; exit 1; }
  with pnpm mock:courses > "$log/courses.log" 2>&1 || { tail -n 30 "$log/courses.log" >&2; exit 1; }
fi
set -m # each job gets a process group of its own
(cd packages/backend && exec ../../scripts/with-mock.sh tsx ../../scripts/credentials-cli.ts with-env packages/backend/.env.local -- tsx src/index.ts) > "$log/backend.log" 2>&1 &
(cd packages/frontend && exec ../../scripts/with-mock.sh pnpm exec vite) > "$log/frontend.log" 2>&1 &
for _ in $(seq 60); do
  curl -fs http://127.0.0.1:6763/api/health > /dev/null && curl -fs http://127.0.0.1:6765/ > /dev/null && ready=1 && break
  sleep 0.5
done
[ -n "${ready:-}" ] || { tail -n 20 "$log"/{backend,frontend}.log >&2; exit 1; }
BASE_URL=http://localhost:6765 node packages/frontend/scripts/screenshots.mjs
