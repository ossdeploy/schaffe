# Schaffe

**API-first HR tool for medium to large enterprises, built from the needs and experience of many years as a manager.**



Find employees and their roles (people directory)
<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/people-dark.png">
  <img width="640" src="docs/screenshots/people.png" alt="Schaffe showing the people directory of a fictional company">
</picture>
</p>

Find organizational units and their relationships (org units graph)
<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/org-units-graph-dark.png">
  <img width="640" src="docs/screenshots/org-units-graph.png" alt="Schaffe showing the org units of a fictional company as a graph, from the company through divisions and departments to teams, with dashed lines for matrix relations">
</picture>
</p>


## Quickstart

Requirements: Node ≥ 24, pnpm 10, Docker.

```sh
pnpm install
pnpm mock   # demo data, http://localhost:6755
pnpm dev    # your own data, http://localhost:6744
```

Both create `../credentials/` (never inside this repo) if needed, start Postgres and PostgREST, run the migrations and
then the app. They use separate containers, databases and ports, so they can run at the same time:

| | `pnpm dev` | `pnpm mock` |
|---|---|---|
| App | http://localhost:6744 | http://localhost:6755 |
| Backend / PostgREST / Postgres | 6743 / 6742 / 6741 | 6753 / 6752 / 6751 |
| Sign-in | OpenID Connect; set `OIDC_ISSUER`, `OIDC_CLIENT_ID` and, unless the client is public, `OIDC_CLIENT_SECRET` in `../credentials/packages/backend/.env.local` | demo users |
| Database | `schaffe_localhost`, starts empty, never gets mock data | `schaffe_mock`, **erased and seeded again on every start** |
| Log files, one per start | `../logs/dev/` | `../logs/mock/` |

The mock data is the fictional **Black Forest Sensors** (about 130 people in 17 org units), which builds sensors for robots. To run any other script against the mock
stack, put `pnpm with-mock` in front, e.g. `pnpm with-mock pnpm local:postgres:psql`.

Demo users (mock login): `ceo@blackforest-sensors.example`, `hr.admin@blackforest-sensors.example` (HR, can edit),
`manager@blackforest-sensors.example`, `employee@blackforest-sensors.example`.

`pnpm install` also activates the git hooks in `.githooks/`: `pre-push` scans the commits to be pushed for secrets with
[gitleaks](https://github.com/gitleaks/gitleaks) (needs Docker). For a false positive, append `gitleaks:allow` as a comment to the line.

## Scripts

| script | does |
|---|---|
| `pnpm dev` | credentials init → compose up (wait healthy) → migrate → backend + frontend |
| `pnpm mock` | the same on the mock stack, with reset and seed |
| `pnpm mock:db` | only the mock database, without starting the app; needed once before the backend and MCP tests |
| `pnpm mock:courses` | adds five real SCORM courses to the running mock database; part of `pnpm mock`. Downloaded once (about 50 MB) into `tmp/courses`, skipped with a warning when offline |
| `pnpm with-mock <command>` | run a command against the mock stack |
| `pnpm build` / `lint` / `typecheck` | all packages |
| `pnpm commit "feat(goals): …"` | commit what is staged, raise the version and write `CHANGELOG.md` (rules: `AGENTS.md`) |
| `pnpm screenshots` | renew the pictures in `docs/screenshots/` and their copies in `deploy/ossdeploy/screenshots/`; a running `pnpm mock` is not touched |
| `pnpm release:prepare` | point `deploy/` at the current version; publishing is the tag it names at the end |
| `pnpm local:credentials:init` / `:check` | create / verify `../credentials/**/.env.local` from the tracked `.env.example` files |
| `pnpm local:compose:up` / `:down` / `:logs` | docker compose (secrets loaded from `../credentials/.env.local`) |
| `pnpm local:postgres:migrate` / `:rollback` / `:reset` / `:psql` | database |
| `pnpm local:postgrest:reload` | `NOTIFY pgrst, 'reload schema'` and wait until PostgREST is ready |
| `pnpm local:jwt [role] [sub]` | print a PostgREST JWT, e.g. `curl -H "Authorization: Bearer $(pnpm -s local:jwt)" localhost:6742/people?limit=3` |
| `pnpm -s cli <command>` | the command line from this repository, e.g. `pnpm -s cli login http://localhost:6755` ([docs/features/api.md](docs/features/api.md)) |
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
packages/cli       @ossdeploy/schaffe  command line, one file without dependencies
packages/frontend  @schaffe/frontend Vite + React SPA
scripts/           credentials helpers (SCHAFFE_CREDENTIALS_DIR, default ../credentials)
```

What the app can do, with pictures: [`docs/features/`](docs/features/README.md). Compliance specifications (GDPR, audit log, retention, …): [`specs/`](specs/README.md).

Secrets: env files live in `../credentials/` and are loaded with
`tsx scripts/credentials-cli.ts with-env <file> -- <command>`. Never create `.env` files inside the repo.

## License

[GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only).
