# Schaffe

API-first HR tool for medium to large enterprises: people directory (employees + contractors), org units as a
DAG, reporting lines (solid + dotted), generic person attributes and a transaction log of every change.

The single source of truth for architecture and contracts is [`docs/00_implementation_plan.md`](docs/00_implementation_plan.md).

## Quickstart

Requirements: Node ≥ 24, pnpm 10, Docker.

```sh
pnpm install && pnpm mock && pnpm dev
```

`pnpm mock` creates `../credentials/` (never inside this repo), starts Postgres (`localhost:6741`) and PostgREST
(`localhost:6742`), resets the database, runs the migrations and seeds the fictional **Nordlicht Group**
(~900 people, ~80 org units). It is safe to run again at any time.

Demo users (mock login): `ceo@nordlicht.example`, `hr.admin@nordlicht.example` (HR, can edit),
`manager@nordlicht.example`, `employee@nordlicht.example`.

## Scripts

| script | does |
|---|---|
| `pnpm mock` | credentials init → compose up (wait healthy) → reset → migrate → seed → reload PostgREST |
| `pnpm dev` / `build` / `lint` / `typecheck` | all packages |
| `pnpm local:credentials:init` / `:check` | create / verify `../credentials/**/.env.local` from the tracked `.env.example` files |
| `pnpm local:compose:up` / `:down` / `:logs` | docker compose (secrets loaded from `../credentials/.env.local`) |
| `pnpm local:postgres:migrate` / `:rollback` / `:reset` / `:seed` / `:psql` | database |
| `pnpm local:postgrest:reload` | `NOTIFY pgrst, 'reload schema'` and wait until PostgREST is ready |
| `pnpm local:jwt [role] [sub]` | print a PostgREST JWT, e.g. `curl -H "Authorization: Bearer $(pnpm -s local:jwt)" localhost:6742/people?limit=3` |
| `pnpm mcp:stdio` | MCP server over stdio |

## Deployment

`deploy/compose.yml` runs the container image behind your own reverse proxy and identity provider; `deploy/ossdeploy/`
is the package for [OSS Deploy](https://www.ossdeploy.com). Details: [`docs/10_oss_deploy_integration.md`](docs/10_oss_deploy_integration.md).

## Layout

```
packages/shared    @schaffe/shared   zod schemas + types of the API rows, MOCK_USERS
packages/db        @schaffe/db       knex migrations (schaffe / api / audit / app_private), mock data generator
packages/backend   @schaffe/backend  Fastify BFF: OIDC + mock login, PostgREST proxy, OpenAPI
packages/mcp       @schaffe/mcp      MCP server
packages/frontend  @schaffe/frontend Vite + React SPA
scripts/           credentials helpers (SCHAFFE_CREDENTIALS_DIR, default ../credentials)
```

Compliance specifications (GDPR, audit log, retention, …): [`specs/`](specs/README.md).

Secrets: env files live in `../credentials/` and are loaded with
`tsx scripts/credentials-cli.ts with-env <file> -- <command>`. Never create `.env` files inside the repo.
