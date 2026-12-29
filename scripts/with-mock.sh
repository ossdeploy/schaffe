#!/bin/sh
# Runs a command against the mock stack (containers, database and ports of its own) instead of the one of `pnpm dev`:
#   pnpm with-mock pnpm local:postgres:psql
# Variables set here win over the credentials files, which still provide the secrets.
export SCHAFFE_STACK=schaffe-mock SCHAFFE_DB=schaffe_mock
export SCHAFFE_POSTGRES_PORT=6751 SCHAFFE_POSTGREST_PORT=6752 PORT=6753 SCHAFFE_FRONTEND_PORT=6755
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
