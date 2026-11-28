# Kollege — implementation plan & contracts

Kollege is an API-first HR tool for medium to large enterprises. This file is the single source of
truth for all contributors (human or agent). If code and this file disagree, fix one of them.

## 0. Scope of milestone 1 (current)

Implemented now:

- Workspace, credentials handling, docker compose (Postgres + PostgREST), knex migrations
- Data model: people (employees + contractors, start/end dates), org units as a DAG,
  memberships, reporting lines (solid + dotted), generic person attributes
- Transaction log of all changes (generic audit trigger) — from day one
- Mock data (`pnpm mock`) for development and screenshots
- Backend (BFF): SSO via OIDC (OSS Deploy compatible) + mock login, PostgREST proxy, OpenAPI
- MCP server (people / org units / search / change log tools)
- Frontend: app shell, Ctrl+K search, **global directory** (people list + profile),
  **org units** (DAG chart + list + detail)

Later milestones (do NOT implement yet, but keep the nav entries as disabled "coming soon"):
growth talks, open positions + job board sync (LinkedIn, StepStone, …), goals & OKRs
(yearly/quarterly/monthly, top-down/bottom-up, visibility public/private/shared), change-log UI.

## 1. Tech stack (non-negotiable)

- pnpm 10 workspace, Node ≥ 24, TypeScript everywhere, ESM (`"type": "module"`)
- Postgres 18 (docker image `postgres:18-alpine`), PostgREST v12/13 (docker image `postgrest/postgrest`)
- knex for migrations and backend SQL; zod for validation
- Backend: Fastify 5 + @fastify/swagger(+ui) — OpenAPI with examples for every endpoint
- Frontend: Vite + React 19 + TanStack Query (all API calls) + TanStack Router + Ant Design 6 + echarts
- MCP: `@modelcontextprotocol/sdk`
- Dates: ISO strings, `YYYY-MM-DD` and `YYYY-MM-DDTHH:mm:ssZ` (also in the UI)

## 2. Folder layout (mirrors ossdeploy_com)

```
kollege/
  credentials/                    ← NEVER inside src; mirrors repo paths
    packages/backend/.env.local
    packages/mcp/.env.local
    .env.local                    ← used by docker compose (postgres/postgrest)
  src/                            ← repo root (pnpm-workspace.yaml lives here)
    package.json  pnpm-workspace.yaml  docker-compose.yml  tsconfig.base.json  .gitignore  README.md
    .env.example                  ← tracked templates next to where the env file "would" live
    docs/                         ← arc42-style docs, mermaid diagrams
    scripts/credentials.ts        ← credentials dir helpers (KOLLEGE_CREDENTIALS_DIR, default ../credentials)
    scripts/credentials-cli.ts    ← init | check | with-env <file>... -- <cmd> | path <file>
    packages/shared/              ← @kollege/shared: zod schemas + TS types shared by all packages
    packages/db/                  ← @kollege/db: knex migrations, mock data generator (pnpm mock)
    packages/backend/             ← @kollege/backend: Fastify BFF, OIDC, PostgREST proxy
    packages/mcp/                 ← @kollege/mcp: MCP server (stdio + streamable HTTP)
    packages/frontend/            ← @kollege/frontend: Vite React SPA
```

`.env` files are **never** created inside `src/`. `pnpm local:credentials:init` copies each tracked
`.env.example` to the mirrored path in `../credentials/` (never overwrites, chmod 600) and fills
keys whose example value is `__GENERATE__` with a random 48-char secret.

## 3. Ports (localhost)

| service    | port |
|------------|------|
| postgres   | 6741 |
| postgrest  | 6742 |
| backend    | 6743 |
| frontend   | 6744 (Vite proxies `/api` and `/mcp` → 6743) |

Docker container names: `kollege-localhost-postgres`, `kollege-localhost-postgrest`.
DB name `kollege_localhost`, owner user `kollege` / password `kollege` (dev only).

## 4. Root scripts

| script | does |
|---|---|
| `pnpm mock` | credentials:init (idempotent) → compose up (wait healthy) → reset schema → migrate → seed mock data → reload PostgREST schema cache |
| `pnpm dev` | backend + frontend (+ MCP HTTP is mounted in backend) in parallel |
| `pnpm build` / `pnpm lint` / `pnpm typecheck` | all packages |
| `pnpm local:credentials:init` / `:check` | credentials |
| `pnpm local:compose:up` / `:down` | docker |
| `pnpm local:postgres:migrate` / `:reset` / `:psql` | db |
| `pnpm mcp:stdio` | MCP server over stdio (for Claude Code / desktop) |
| `pnpm local:postgres:rollback` / `:seed` / `pnpm local:postgrest:reload` | last migration batch / mock seed only / NOTIFY pgrst + wait ready |
| `pnpm local:jwt [role] [sub]` | print an HS256 PostgREST JWT (default `kollege_employee`, sub = `employee@` demo user) |

Root `.env.example` (→ `../credentials/.env.local`, used by compose and `@kollege/db`): `DATABASE_URL`,
`KOLLEGE_AUTHENTICATOR_PASSWORD`, `PGRST_JWT_SECRET`, `POSTGREST_URL`. Compose is always run through
`credentials-cli.ts with-env .env.local` (the `local:compose:*` scripts), so secrets are interpolated from there.
`__GENERATE__` values are generated once per key name per `init` run; keys that already exist in another
credentials file are reused, so `PGRST_JWT_SECRET` is identical in all three files (`credentials:check` verifies it).

## 5. Database contract

Schemas:
- `kollege` — base tables (not exposed). RLS enabled on all tables.
- `api` — the ONLY schema PostgREST exposes (`PGRST_DB_SCHEMAS=api`). Views (`security_invoker = true`)
  and functions over `kollege`. Writes go through auto-updatable views where simple.
- `audit` — change log.
- `app_private` — backend-only tables (sessions). Not granted to PostgREST roles.

Roles: `kollege_authenticator` (LOGIN, NOINHERIT, used by PostgREST), `kollege_anon` (nothing),
`kollege_employee` (read all directory data), `kollege_hr` (read + write), `kollege_service`
(read all, used by MCP/backend service calls). Role comes from JWT claim `role`.

JWT for PostgREST: HS256 with secret `PGRST_JWT_SECRET` (≥ 32 chars), claims:
`{ role, sub: <person uuid or "service:<name>">, email, name, groups: string[], exp }`.
The audit trigger reads the actor from `current_setting('request.jwt.claims', true)::json`.

### Base tables (kollege schema)

All have `id uuid primary key default gen_random_uuid()`, `created_at`, `updated_at timestamptz`
(trigger-maintained) unless noted.

- `people`: `employee_number text unique`, `given_name`, `family_name`, `display_name` (generated),
  `email citext unique`, `phone`, `job_title`, `worker_type` enum `employee|contractor|intern|working_student`,
  `contractor_company text null`, `location`, `country_code char(2)`, `timezone`,
  `start_date date not null`, `end_date date null`, `end_reason text null`, `avatar_url text null`.
- `org_units`: `code text unique` (e.g. `ENG-PLAT`), `name`, `kind` enum
  `company|division|department|team|chapter|guild|project`, `description`, `cost_center`,
  `valid_from date`, `valid_to date null`.
- `org_unit_edges`: `parent_id`, `child_id` (FK org_units), `edge_type` enum `primary|secondary`,
  PK(parent_id, child_id). Check parent≠child. **Cycle prevention trigger** (recursive CTE).
  At most one `primary` parent per child (partial unique index).
- `memberships`: `person_id`, `org_unit_id`, `role` enum `member|lead|deputy`, `is_primary bool`,
  `allocation_percent int default 100`, `valid_from`, `valid_to null`.
- `reporting_lines`: `person_id`, `manager_id` (FK people), `line_type` enum `solid|dotted`,
  `valid_from`, `valid_to null`. Check person≠manager. At most one *current* solid line per person.
  Cycle prevention for solid lines.
- `attribute_definitions`: `key text unique`, `label`, `value_type` enum `text|number|date|boolean|enum`,
  `enum_values text[]`, `description`.
- `person_attributes`: `person_id`, `attribute_key` (FK attribute_definitions.key), `value jsonb`,
  `valid_from`, `valid_to null`.

### Audit (audit schema)

`audit.change_log(id bigserial pk, occurred_at timestamptz default now(), txid bigint default txid_current(),
actor_sub text, actor_email text, table_name text, row_id uuid, operation text (INSERT|UPDATE|DELETE),
old_data jsonb, new_data jsonb, changed_fields text[])`. One generic trigger `audit.log_change()`
attached AFTER INSERT/UPDATE/DELETE on every `kollege.*` table. Append-only (revoke update/delete).
Mock seeding sets actor to `system:mock-seed`.

### API views & functions (api schema) — PostgREST surface

Status logic (computed, `current_date` based):
`status` = `preboarding` (start_date > today) | `leaving` (end_date ≥ today and ≤ today+90) |
`left` (end_date < today) | `active`.

- `api.people` — all person columns + `status`, `primary_org_unit_id`, `primary_org_unit_name`,
  `primary_org_unit_code`, `manager_id`, `manager_name` (current solid), `direct_report_count`,
  `tenure_days`.
- `api.org_units` — all columns + `primary_parent_id`, `parent_ids uuid[]`, `child_count`,
  `member_count` (current memberships, direct), `total_headcount` (distinct current people in the
  unit and all descendants), `lead_person_id`, `lead_name`.
- `api.org_unit_edges` — passthrough.
- `api.memberships` — + `person_name`, `org_unit_name`, `org_unit_code`, `is_current`.
- `api.reporting_lines` — + `person_name`, `manager_name`, `is_current`.
- `api.attribute_definitions`, `api.person_attributes` — passthrough (+ label).
- `api.change_log` — read-only view over `audit.change_log`.
- `api.search(q text, max_results int default 20)` → setof
  `(kind text /* person|org_unit */, id uuid, title text, subtitle text, rank real)`;
  trigram (`pg_trgm`) + prefix matching on names, email, employee_number, job title, unit code/name.
- `api.org_unit_descendants(unit_id uuid)` / `api.org_unit_ancestors(unit_id uuid)` →
  setof `(id, name, code, kind, depth int)`.
- `api.management_chain(person_id uuid)` → setof `(id, display_name, job_title, depth int)` (solid, upwards).
- `api.headcount_timeline(months int default 24, org_unit_id uuid default null)` →
  setof `(month date, headcount int, joiners int, leavers int, employees int, contractors int)`.

Grants: `kollege_employee`, `kollege_service`: SELECT on all api views + EXECUTE on functions.
`kollege_hr`: additionally INSERT/UPDATE/DELETE on the writable views.

### Implementation notes (phase 1 — binding for other packages)

- PostgREST image `postgrest/postgrest:v13.0.7`. Extra extension `btree_gist` (exclusion constraints).
- Validity "current" = `valid_from <= current_date and (valid_to is null or valid_to >= current_date)` (both inclusive).
- "At most one current solid line per person" is enforced stricter as an exclusion constraint: solid lines of a
  person never overlap in time (same for primary memberships and for values of one attribute key).
- `api.people.primary_org_unit_*` / `manager_*`: the current row, else the upcoming one (preboarding), else the
  most recent one (left). `direct_report_count` counts current solid lines only.
- Additive view columns: `api.memberships.org_unit_kind`; `api.reporting_lines.person_job_title`,
  `manager_job_title`; `api.person_attributes.value_type`, `is_current`; `api.change_log.subject_person_id`,
  `subject_org_unit_id` (the person / unit a change is about — use these for profile and unit history).
- `audit.change_log.row_id` for `org_unit_edges` (composite PK) is the `child_id`. Updates that change nothing but
  `updated_at` are not logged. Actor fallback order: JWT `sub` → `kollege.actor` setting → `role:<jwt role>` → `db:<session user>`.
  Direct DB sessions (not PostgREST) may set `kollege.occurred_at` to backdate (used by the mock seed only).
- `api.org_unit_descendants` / `api.org_unit_ancestors` / `api.management_chain` include the start node at depth 0.
- `api.headcount_timeline`: one row per month (first day), oldest first; headcount as of month end (today for the
  current month); `employees` = everyone except contractors; with `org_unit_id`, people with a membership in that
  unit's subtree valid on the respective day.
- `app_private.sessions(id text pk, sub, person_id uuid null → people, email, name, role check
  kollege_employee|kollege_hr, groups text[], id_token, data jsonb, created_at, updated_at, expires_at)`.
- Errors: cycle violations raise SQLSTATE `23514` (PostgREST → 400), overlap violations `23P01`, unique `23505` (409).

## 6. Mock data (packages/db)

Deterministic (seeded PRNG, `@faker-js/faker` with fixed seed), relative to `current_date`.
Fictional enterprise **"Nordlicht Group"** (~900 people, ~80 org units):
- 1 company → 8 divisions (Engineering, Product, Sales, Marketing, Customer Success, Finance,
  People & Culture, Operations & Legal) → departments → teams.
- Matrix units forming a real DAG: chapters/guilds (e.g. "Frontend Guild", "Security Chapter",
  "Data Council") with 2–4 secondary parents; projects ("Project Aurora") under Engineering + Product.
- ~15 % contractors (with `contractor_company`), a few interns/working students.
- ~3 % preboarding (start in next 1–60 days), ~3 % leaving (end in next 1–90 days),
  ~8 % left (alumni with end_date in past 2 years), rest active. Start dates spread over 12 years.
- Solid reporting tree consistent with the org (team lead → dept head → division head → CEO),
  ~10 % dotted lines (matrix leads). Leads have `memberships.role = 'lead'`.
- Attribute definitions: `seniority` (enum), `employment_level` (number, %), `cost_center`,
  `work_model` (enum remote|hybrid|office), `languages` (text), `security_clearance` (boolean).
- Locations: Berlin, Munich, Hamburg, Vienna, Zurich, Amsterdam, Lisbon, Remote.
- Demo login users (mock auth), all real rows in `people`: `ceo@nordlicht.example` (kollege_employee,
  top of the solid tree), `hr.admin@nordlicht.example` (kollege_hr), `manager@nordlicht.example`
  (team lead with reports, kollege_employee), `employee@nordlicht.example` (kollege_employee).
  The mock user list lives in `@kollege/shared` (`MOCK_USERS`) so db seed and backend agree.
- Seed also creates some audit history (a few updates: title changes, team moves) so profiles have history.
  Implemented: rows are inserted as `system:mock-seed`, backdated to ~3 weeks before they became valid; then
  ~130 history events (promotions, team moves, resignations of leaving/left employees, relocations, an org unit
  rename, a late secondary edge) are applied by `hr.admin@` (actor = its person id), backdated to their date.
  The demo employee moved Integrations → Web a year ago and is in the Frontend Guild + Project Aurora (dotted line).
  Person ids are deterministic for a given code + date, but always look demo users up by e-mail.

## 7. Backend (packages/backend) contract

Fastify on 6743. Env (`../credentials/packages/backend/.env.local`):
`DATABASE_URL`, `POSTGREST_URL`, `PGRST_JWT_SECRET`, `SESSION_SECRET`, `PUBLIC_BASE_URL`
(http://localhost:6744), `AUTH_MODE` (`oidc|mock`, default `mock` in example),
`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_SCOPES` (default `openid profile email`),
`OIDC_DISPLAY_NAME` (default `OSS Deploy`), `OIDC_GROUPS_CLAIM` (default `groups`),
`OIDC_GROUP_HR` (default `kollege-hr`), `OIDC_CALLBACK_PATH` (default `/api/auth/callback`).

OSS Deploy compatibility (matches other OSS Deploy deployables, e.g. Haben): Keycloak confidential
client, authorization code flow **with PKCE S256**, discovery via `${OIDC_ISSUER}/.well-known/openid-configuration`,
redirect URI `${PUBLIC_BASE_URL}${OIDC_CALLBACK_PATH}`, post-logout redirect `${PUBLIC_BASE_URL}/*`,
RP-initiated logout via `end_session_endpoint`, roles from the groups claim. Use `openid-client` v6.

Endpoints:
- `GET /api/auth/config` → `{ mode, displayName, mockUsers?: [{email, name, role}] }`
- `GET /api/auth/login?returnTo=` → redirect to IdP (oidc) ; `POST /api/auth/mock-login {email}` (mock only)
- `GET /api/auth/callback` → session, redirect to returnTo
- `POST /api/auth/logout` → `{ redirectUrl }`
- `GET /api/me` → `{ sub, personId, email, name, role, groups }` or 401
- `ALL /api/rest/*` → proxied to PostgREST with a short-lived JWT minted from the session
  (role `kollege_hr` if user in `OIDC_GROUP_HR` group, else `kollege_employee`). Pass through
  query string, `Prefer`, `Range`, `Content-Profile` headers and `Content-Range` response header.
  Also accepts `Authorization: Bearer <OIDC access token>` (validated against issuer JWKS) for API clients.
- `ALL /mcp` → MCP streamable HTTP (from @kollege/mcp), same auth as above.
- `GET /api/health`, `GET /api/docs` (swagger UI)

Sessions: server-side in `app_private.sessions` (id, sub, person_id, email, name, role, groups, id_token,
expires_at); httpOnly SameSite=Lax cookie `kollege_session` signed with `SESSION_SECRET`.
User → person mapping: lower(email) = people.email.

### Implementation notes (backend — binding for frontend / MCP)

- Layout: `src/env.ts` (zod env, fail fast listing keys only), `src/app.ts` (`buildApp(env, opts)` — used by tests via
  `app.inject`), `src/lib/{oidc,sessions,auth,jwt,roles,return-to}.ts`, `src/routes/{auth,rest-proxy,mcp,health}.ts`.
  Swagger UI at `/api/docs`, OpenAPI JSON at `/api/docs/json` (zod schemas via fastify-type-provider-zod, examples via `.meta`).
- Extra env (all optional, defaults in code): `HOST` (0.0.0.0; .env.example uses 127.0.0.1), `LOG_LEVEL`,
  `NODE_ENV` (production → JSON logs), `OIDC_ACCESS_TOKEN_AUDIENCE` (accepted `aud`/`azp` of Bearer tokens, default
  `OIDC_CLIENT_ID`), `SESSION_IDLE_TTL_MINUTES` (480, sliding), `SESSION_MAX_AGE_HOURS` (168, absolute),
  `POSTGREST_JWT_TTL_SECONDS` (300). `OIDC_ISSUER` must be https except for localhost.
- `GET /api/auth/config` → `{ mode, displayName, loginUrl: '/api/auth/login', mockUsers?: [{email, name, role, jobTitle, description}] }`;
  `displayName` is `OIDC_DISPLAY_NAME` (oidc) or `Demo users` (mock).
- `GET /api/auth/login` in mock mode → 302 `${PUBLIC_BASE_URL}/login?returnTo=…`. `returnTo` must be a relative path
  (`/…`, no `//`, no `\`, no control chars/whitespace), otherwise `/`.
- Callback failures redirect to `${PUBLIC_BASE_URL}/login?error=<login_expired|idp_error|login_failed|not_enabled>`.
  Login transaction (state, nonce, PKCE verifier, returnTo) = signed httpOnly cookie `kollege_oidc`, Path = callback path, 10 min.
  Token endpoint auth: client_secret_post. Claims: id_token merged with UserInfo (UserInfo wins).
- `POST /api/auth/mock-login {email, returnTo?}` → `{ me, returnTo }` (+ session cookie); 400 unknown e-mail, 404 in oidc mode.
  Mock sessions have `sub = "mock:<email>"`.
- `POST /api/auth/logout` → `{ redirectUrl }`: oidc → `end_session_endpoint?post_logout_redirect_uri=${PUBLIC_BASE_URL}/login&client_id&id_token_hint`;
  mock → `${PUBLIC_BASE_URL}/login`. Idempotent.
- `GET /api/me` → `{ sub, personId, email, name, role, groups, authMethod: session|oidc_bearer|postgrest_bearer, expiresAt|null }`.
  `role` can be any `KollegeRole` for mock-mode PostgREST bearers (e.g. `kollege_service`).
- Sessions: `app_private.sessions.id` = SHA-256 of the random cookie token (DB dump ≠ usable sessions), `data.authMode`.
  Expiry slides (written at most once a minute), capped at created_at + max age; expired rows are deleted at startup and every 15 min.
- **CSRF**: every non-GET/HEAD/OPTIONS request without `Authorization: Bearer` that carries the session cookie or targets
  `/api/auth/*` needs `X-Requested-With: kollege` **or** `Origin` = origin of `PUBLIC_BASE_URL` → else 403. The SPA should
  always send `X-Requested-With: kollege` on writes.
- PostgREST JWT `sub`: `personId`, else `oidc:<sub>` (mock sessions: `mock:<email>`). Cached per session/bearer, re-minted
  when < 1/3 of the lifetime is left. In mock mode a valid PostgREST JWT Bearer is forwarded unchanged.
- Proxy also forwards `If-Match`/`If-None-Match` and returns `Preference-Applied`, `Content-Location`, `ETag`; a
  relative `Location`/`Content-Location` is rewritten to `/api/rest/…`. Upstream unreachable → 502.
- `/mcp`: `createMcpHttpHandler({ postgrestUrl })` from `@kollege/mcp/http`, imported dynamically at startup; if the import
  fails the route is not registered (log line + `GET /api/health` → `mcp: false`). Fastify parses the JSON body, the
  route hijacks the reply and passes `(req.raw, res.raw, body, mintedJwt)`. The handler is stateless (POST only, GET/DELETE → 405).
- `GET /api/health` → `{ status: ok|degraded, authMode, mcp, checks: { database, postgrest } }`, 503 when degraded.
- Security headers on every response (nosniff, X-Frame-Options DENY, Referrer-Policy no-referrer, COOP/CORP same-origin,
  `Cache-Control: no-store` on /api, strict CSP except Swagger UI, HSTS when https). Logs redact cookies, authorization and
  `code`/`state`/token query parameters.
- OSS Deploy deployment sketch: `docs/10_oss_deploy_integration.md`.

## 8. MCP server (packages/mcp)

Exports `createKollegeMcpServer(ctx: { postgrestUrl, token: () => Promise<string> })` and a stdio
entry (`pnpm mcp:stdio`, mints a `kollege_service` JWT from `PGRST_JWT_SECRET`). All tools go through
PostgREST (API first), never directly to SQL. Tools (zod input schemas, read-only for milestone 1):
`search`, `list_people` (filters: status, worker_type, org_unit_id, location, q, limit/offset),
`get_person` (incl. memberships, reporting lines solid+dotted, direct reports, attributes),
`list_org_units` (kind, q), `get_org_unit` (parents, children, members, lead, headcount),
`get_org_unit_tree` (descendants), `get_management_chain`, `list_changes` (table, row_id, since, limit),
`headcount_timeline`.

## 9. Frontend (packages/frontend)

Vite on 6744, proxy `/api` + `/mcp` → 6743. All data via TanStack Query hitting `/api/rest/...`.
Ant Design 6, light + dark theme toggle, echarts for all charts. Routes:
- `/login` — "Sign in with {displayName}" (oidc) or demo-user cards (mock)
- `/` → redirect `/people`
- `/people` — global directory: KPI tiles (active, contractors, preboarding, leaving), headcount
  timeline chart (echarts), filter bar (search, status, worker type, org unit, location), table
  (avatar initials, name, title, primary unit, manager, type tag, status tag, start, end, location),
  server-side pagination/sort via PostgREST (`order`, `limit/offset`, `Prefer: count=exact`).
- `/people/$personId` — profile: header card, details, memberships, reporting lines (solid vs dotted
  visually distinct), management chain, direct reports, attributes, change history timeline.
- `/org-units` — tabs: **Graph** (echarts graph, layered DAG layout computed client-side,
  primary edges solid, secondary edges dashed, colored by kind, zoom/pan, click → detail),
  **List** (table with kind, parents, headcount).
- `/org-units/$orgUnitId` — details, parents (multiple), children, lead, members table,
  sub-graph, headcount chart, history.
- Ctrl+K / Cmd+K command palette (global) using `api.search` RPC + quick navigation.
- Sidebar nav: People, Org units, then disabled "coming soon": Growth talks, Open positions, Goals & OKRs, Change log.

### Implementation notes (frontend)

- Structure mirrors ossdeploy_com: code-based TanStack Router (`src/router.tsx`), pages in `src/app/<route>/page.tsx`,
  all HTTP in `src/api/*` (TanStack Query hooks, query keys in `api/keys.ts`, typed PostgREST helper `rest<T>()`), row
  types from `@kollege/shared`. Details: `packages/frontend/README.md`.
- DAG layering: longest path over primary edges, **plus** secondary edges as constraints (target below source), so dashed
  matrix edges never point backwards (guilds whose secondary parent is a team land one layer further right). Rendered
  left-to-right (the leaf layer has ~45 units — too wide for top-down).
- People directory: status filter defaults to "current" (preboarding + active + leaving; alumni via the status filter).
  The org unit filter matches people with a current or upcoming membership anywhere in the unit's subtree
  (`memberships!inner` embed over `org_unit_descendants`), not only the primary unit. The End column is shown on ≥ 1600 px
  screens only (the status tag shows "Leaves/Left YYYY-MM-DD" anyway).
- Profile reporting graph shows the immediate neighbourhood (solid + dotted managers → person → solid + dotted reports,
  max 30 each); the full management chain is the breadcrumb above it.
- Dev without backend: `KOLLEGE_DEV_DIRECT=1` (`pnpm --filter @kollege/frontend dev:direct`) proxies `/api/rest` to
  PostgREST with a `kollege_hr` token from `pnpm local:jwt` and stubs the auth endpoints.
- Screenshots: `pnpm --filter @kollege/frontend screenshots` (Playwright, dev server must run) → `docs/screenshots/`.
