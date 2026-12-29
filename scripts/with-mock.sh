#!/bin/sh
# Runs a command against the mock stack (containers, database and ports of its own) instead of the one of `pnpm dev`:
#   pnpm with-mock pnpm local:postgres:psql
# Variables set here win over the credentials files, which still provide the secrets.
# One more stack beside it, for example to run tests without touching the demo: SCHAFFE_STACK=schaffe-checks SCHAFFE_PORTS=679
p=${SCHAFFE_PORTS:-675}
export SCHAFFE_STACK="${SCHAFFE_STACK:-schaffe-mock}" SCHAFFE_DB=schaffe_mock
export SCHAFFE_POSTGRES_PORT="${p}1" SCHAFFE_POSTGREST_PORT="${p}2" PORT="${p}3" SCHAFFE_FRONTEND_PORT="${p}5"
export DATABASE_URL="postgres://schaffe:schaffe@localhost:$SCHAFFE_POSTGRES_PORT/$SCHAFFE_DB"
export POSTGREST_URL="http://localhost:$SCHAFFE_POSTGREST_PORT"
export SCHAFFE_POSTGREST_URL="http://127.0.0.1:$SCHAFFE_POSTGREST_PORT"
export SCHAFFE_BACKEND_URL="http://127.0.0.1:$PORT"
export PUBLIC_BASE_URL="http://localhost:$SCHAFFE_FRONTEND_PORT"
export SCORM_BASE_URL="http://scorm.localhost:$PORT"
export AUTH_MODE=mock
# browsers share cookies between the ports of a host: a name of its own keeps both sign-ins apart
export SESSION_COOKIE_NAME=schaffe_mock_session
exec "$@"
