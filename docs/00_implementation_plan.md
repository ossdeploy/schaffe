# Schaffe — implementation plan & contracts

Schaffe is an API-first HR tool for medium to large enterprises. This file is the single source of
truth for all contributors (human or agent). If code and this file disagree, fix one of them.

## 0. Scope of milestone 1 (done; milestone 2 = growth talks, see §10; milestone 3 = goals & OKRs, see §11; milestone 4 = open positions, see §12; point-in-time directory, see §13; milestone 5 = OKRs and goals separated, see §14)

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

All planned milestones are implemented. Compliance requirements and their open points: `specs/`.
Change-log UI: done (`/admin/changes`, see §9).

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
schaffe/
  credentials/                    ← NEVER inside src; mirrors repo paths
    packages/backend/.env.local
    packages/mcp/.env.local
    .env.local                    ← used by docker compose (postgres/postgrest)
  logs/dev/  logs/mock/           ← output of `pnpm dev` / `pnpm mock`, one file per start (scripts/with-log.sh)
  src/                            ← repo root (pnpm-workspace.yaml lives here)
    package.json  pnpm-workspace.yaml  docker-compose.yml  tsconfig.base.json  .gitignore  README.md
    .env.example                  ← tracked templates next to where the env file "would" live
    specs/                        ← compliance specifications (GDPR, audit, retention, …) with status per requirement
    docs/                         ← arc42-style docs, mermaid diagrams
    scripts/credentials.ts        ← credentials dir helpers (SCHAFFE_CREDENTIALS_DIR, default ../credentials)
    scripts/credentials-cli.ts    ← init | check | with-env <file>... -- <cmd> | path <file>
    packages/shared/              ← @schaffe/shared: zod schemas + TS types shared by all packages
    packages/db/                  ← @schaffe/db: knex migrations, mock data generator (pnpm mock)
    packages/backend/             ← @schaffe/backend: Fastify BFF, OIDC, PostgREST proxy
    packages/mcp/                 ← @schaffe/mcp: MCP server (stdio + streamable HTTP)
    packages/frontend/            ← @schaffe/frontend: Vite React SPA
```

`.env` files are **never** created inside `src/`. `pnpm local:credentials:init` copies each tracked
`.env.example` to the mirrored path in `../credentials/` (never overwrites, chmod 600) and fills
keys whose example value is `__GENERATE__` with a random 48-char secret.

## 3. Ports (localhost)

| service    | `pnpm dev` | `pnpm mock` |
|------------|------|------|
| postgres   | 6741 | 6751 |
| postgrest  | 6742 | 6752 |
| backend    | 6743 | 6753 |
| frontend (Vite proxies `/api` and `/mcp` to the backend) | 6744 | 6755 |

Two compose projects from one `docker-compose.yml`: `schaffe-localhost` (DB `schaffe_localhost`) and `schaffe-mock`
(DB `schaffe_mock`); containers are named `<project>-postgres` and `<project>-postgrest`. `scripts/with-mock.sh` holds
what differs. The backend and MCP tests use the mock stack. DB owner user `schaffe` / password `schaffe` (dev only).

## 4. Root scripts

| script | does |
|---|---|
| `pnpm dev` | credentials:init (idempotent) → compose up (wait healthy) → migrate → backend + frontend (+ MCP HTTP is mounted in backend) in parallel; never writes mock data |
| `pnpm mock` | `pnpm mock:db`, `pnpm mock:courses`, then the same app on the mock stack |
| `pnpm mock:db` | the mock stack only: compose up → reset schema → migrate → seed mock data → reload PostgREST schema cache |
| `pnpm with-mock <command>` | run a command against the mock stack |
| `pnpm build` / `pnpm lint` / `pnpm typecheck` | all packages |
| `pnpm local:credentials:init` / `:check` | credentials |
| `pnpm local:compose:up` / `:down` | docker |
| `pnpm local:postgres:migrate` / `:reset` / `:psql` | db |
| `pnpm mcp:stdio` | MCP server over stdio (for Claude Code / desktop) |
| `pnpm local:postgres:rollback` / `pnpm local:postgrest:reload` | last migration batch / NOTIFY pgrst + wait ready |
| `pnpm local:jwt [role] [sub]` | print an HS256 PostgREST JWT (default `schaffe_employee`, sub = `employee@` demo user) |

Root `.env.example` (→ `../credentials/.env.local`, used by compose and `@schaffe/db`): `DATABASE_URL`,
`SCHAFFE_AUTHENTICATOR_PASSWORD`, `PGRST_JWT_SECRET`, `POSTGREST_URL`. Compose is always run through
`credentials-cli.ts with-env .env.local` (the `local:compose:*` scripts), so secrets are interpolated from there.
`__GENERATE__` values are generated once per key name per `init` run; keys that already exist in another
credentials file are reused, so `PGRST_JWT_SECRET` is identical in all three files (`credentials:check` verifies it).

## 5. Database contract

Schemas:
- `schaffe` — base tables (not exposed). RLS enabled on all tables.
- `api` — the ONLY schema PostgREST exposes (`PGRST_DB_SCHEMAS=api`). Views (`security_invoker = true`)
  and functions over `schaffe`. Writes go through auto-updatable views where simple.
- `audit` — change log.
- `app_private` — backend-only tables (sessions). Not granted to PostgREST roles.

Roles: `schaffe_authenticator` (LOGIN, NOINHERIT, used by PostgREST), `schaffe_anon` (nothing),
`schaffe_employee` (read all directory data), `schaffe_hr` (read + write), `schaffe_service`
(read all, used by MCP/backend service calls), `schaffe_admin` (nothing: manages role grants, sees no data).
Role comes from JWT claim `role`.

JWT for PostgREST: HS256 with secret `PGRST_JWT_SECRET` (≥ 32 chars), claims:
`{ role, sub: <person uuid or "service:<name>">, email, name, groups: string[], exp }`.
The audit trigger reads the actor from `current_setting('request.jwt.claims', true)::json`.

### Base tables (schaffe schema)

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
attached AFTER INSERT/UPDATE/DELETE on every `schaffe.*` table. Append-only (revoke update/delete).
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

Grants: `schaffe_employee`, `schaffe_service`: SELECT on all api views + EXECUTE on functions.
`schaffe_hr`: additionally INSERT/UPDATE/DELETE on the writable views.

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
  `updated_at` are not logged. Actor fallback order: JWT `sub` → `schaffe.actor` setting → `role:<jwt role>` → `db:<session user>`.
  Direct DB sessions (not PostgREST) may set `schaffe.occurred_at` to backdate (used by the mock seed only).
- `api.org_unit_descendants` / `api.org_unit_ancestors` / `api.management_chain` include the start node at depth 0.
- `api.headcount_timeline`: one row per month (first day), oldest first; headcount as of month end (today for the
  current month); `employees` = everyone except contractors; with `org_unit_id`, people with a membership in that
  unit's subtree valid on the respective day.
- `app_private.sessions(id text pk, sub, person_id uuid null → people, email, name, role check
  schaffe_employee|schaffe_hr|schaffe_admin, groups text[], id_token, data jsonb, created_at, updated_at, expires_at)`.
- Errors: cycle violations raise SQLSTATE `23514` (PostgREST → 400), overlap violations `23P01`, unique `23505` (409).

## 6. Mock data (packages/db)

Deterministic (seeded PRNG, `@faker-js/faker` with fixed seed), relative to `current_date`.
Fictional company **"Black Forest Sensors"** (about 130 people, 17 org units), which builds sensors for robots:
- 1 company → 5 departments (Research, Engineering, Sales, Marketing, Finance; kind `division`) → teams. Engineering has Software Engineering,
  Robotics Engineering, Mechanical Design, Electronics and Workshop (CNC, 3D printing, assembly, quality).
- Matrix units forming a real DAG: Robot Safety Guild, Project Atlas.
- ~15 % contractors (with `contractor_company`), a few interns/working students.
- ~3 % preboarding (start in next 1–60 days), ~3 % leaving (end in next 1–90 days),
  ~8 % left (alumni with end_date in past 2 years), rest active. Start dates spread over 12 years.
- Solid reporting tree consistent with the org (team lead → dept head → division head → CEO),
  ~10 % dotted lines (matrix leads). Leads have `memberships.role = 'lead'`.
- Attribute definitions: `seniority` (enum), `employment_level` (number, %), `cost_center`,
  `work_model` (enum remote|hybrid|office), `languages` (text), `security_clearance` (boolean).
- Locations: Freiburg (head office), Munich, Zurich (a legal entity of its own), Remote.
- Demo login users (mock auth), all real rows in `people`: `ceo@blackforest-sensors.example` (schaffe_employee,
  top of the solid tree), `hr.admin@blackforest-sensors.example` (schaffe_hr), `manager@blackforest-sensors.example`
  (team lead with reports, schaffe_employee), `employee@blackforest-sensors.example` (schaffe_employee).
  The mock user list lives in `@schaffe/shared` (`MOCK_USERS`) so db seed and backend agree.
- Seed also creates some audit history (a few updates: title changes, team moves) so profiles have history.
  Implemented: rows are inserted as `system:mock-seed`, backdated to ~3 weeks before they became valid; then
  ~130 history events (promotions, team moves, resignations of leaving/left employees, relocations, an org unit
  rename, a late secondary edge) are applied by `hr.admin@` (actor = its person id), backdated to their date.
  The demo employee moved Robotics Engineering → Software Engineering a year ago and is in the Robot Safety Guild + Project Atlas (dotted line).
  Person ids are deterministic for a given code + date, but always look demo users up by e-mail.

## 7. Backend (packages/backend) contract

Fastify on 6743. Env (`../credentials/packages/backend/.env.local`):
`DATABASE_URL`, `POSTGREST_URL`, `PGRST_JWT_SECRET`, `SESSION_SECRET`, `PUBLIC_BASE_URL`
(http://localhost:6744), `AUTH_MODE` (`oidc|mock`, default `oidc`; `pnpm mock` sets `mock`),
`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` (unset: public client, PKCE only), `OIDC_SCOPES` (default `openid profile email`),
`OIDC_DISPLAY_NAME` (default `OSS Deploy`), `OIDC_GROUPS_CLAIM` (default `groups`),
`OIDC_GROUP_HR` (default `schaffe-hr`), `OIDC_GROUPS_ADMIN` (default `tenant_owner,tenant_contributor`),
`OIDC_GROUP_MEMBER` (default `tenant_member`), `OIDC_GROUPS_ALLOWED` (default empty = everyone), `OIDC_CALLBACK_PATH` (default `/api/auth/callback`), `SCORM_BASE_URL` (§18).

OSS Deploy compatibility (matches other OSS Deploy deployables, e.g. Haben): Keycloak confidential
client, authorization code flow **with PKCE S256**, discovery via `${OIDC_ISSUER}/.well-known/openid-configuration`,
redirect URI `${PUBLIC_BASE_URL}${OIDC_CALLBACK_PATH}`, post-logout redirect `${PUBLIC_BASE_URL}/*`,
RP-initiated logout via `end_session_endpoint`, roles from the groups claim. Use `openid-client` v6.

Endpoints:
- `GET /api/auth/config` → `{ mode, displayName, mockUsers?: [{email, name, role}] }`
- `GET /api/auth/login?returnTo=` → redirect to IdP (oidc) ; `POST /api/auth/mock-login {email}` (mock only)
- `GET /api/auth/callback` → session, redirect to returnTo
- `POST /api/auth/logout` → `{ redirectUrl }`
- `GET /api/me` → `{ sub, personId, email, name, role, isAdmin, groups }` or 401
- `GET /api/admin/role-grants`, `PUT|DELETE /api/admin/role-grants/:email` (admins only), see "Roles and grants"
- `ALL /api/rest/*` → proxied to PostgREST with a short-lived JWT minted from the session
  (role: see "Roles and grants"). Pass through
  query string, `Prefer`, `Range`, `Content-Profile` headers and `Content-Range` response header.
  Also accepts `Authorization: Bearer` with an access token of Schaffe (§23) or an OIDC access token (validated against issuer JWKS).
- `ALL /mcp` → MCP streamable HTTP (from @schaffe/mcp), same auth as above.
- `GET /api/health`, `GET /api/docs` (swagger UI)

Sessions: server-side in `app_private.sessions` (id, sub, person_id, email, name, role, groups, id_token,
expires_at); httpOnly SameSite=Lax cookie `schaffe_session` signed with `SESSION_SECRET`.
User → person mapping: lower(email) = people.email, only when the IdP sends `email_verified: true`.

Roles and grants (`src/lib/roles.ts`):

| Groups | Role | Manages grants |
|---|---|---|
| `OIDC_GROUP_HR` | `schaffe_hr` | no |
| `OIDC_GROUPS_ADMIN` | `schaffe_admin`: no data at all, PostgREST answers 403 | yes |
| `OIDC_GROUPS_ADMIN` and `OIDC_GROUP_MEMBER` | `schaffe_employee` | yes |
| anything else (e.g. `tenant_member`) | `schaffe_employee` | no |

Admins grant `schaffe_employee` or `schaffe_hr` to an e-mail address, their own included (`/admin/access` in the SPA). Grants
live in `app_private.role_grants`, are written to the change log and apply with the next request. A grant to oneself
only counts while the user is an admin. `OIDC_GROUPS_ALLOWED` limits who may sign in; admins and HR always may.

### Implementation notes (backend — binding for frontend / MCP)

- Layout: `src/env.ts` (zod env, fail fast listing keys only), `src/app.ts` (`buildApp(env, opts)` — used by tests via
  `app.inject`), `src/lib/{oidc,sessions,auth,jwt,roles,return-to}.ts`, `src/routes/{auth,rest-proxy,mcp,health}.ts`.
  Swagger UI at `/api/docs`, OpenAPI JSON at `/api/docs/json`; the UI also shows the data API from `/api/rest/`, for whoever is signed in (zod schemas via fastify-type-provider-zod, examples via `.meta`).
- Extra env (all optional, defaults in code): `FRONTEND_DIR` (built SPA to serve next to the API, set in the image), `HOST` (127.0.0.1; containers must set 0.0.0.0), `LOG_LEVEL`,
  `NODE_ENV` (production → JSON logs), `OIDC_ACCESS_TOKEN_AUDIENCE` (accepted `aud`/`azp` of Bearer tokens, default
  `OIDC_CLIENT_ID`), `SESSION_IDLE_TTL_MINUTES` (480, sliding), `SESSION_MAX_AGE_HOURS` (168, absolute),
  `POSTGREST_JWT_TTL_SECONDS` (300). `OIDC_ISSUER` must be https except for localhost.
- `GET /api/auth/config` → `{ mode, displayName, loginUrl: '/api/auth/login', mockUsers?: [{email, name, role, jobTitle, description}] }`;
  `displayName` is `OIDC_DISPLAY_NAME` (oidc) or `Demo users` (mock).
- `GET /api/auth/login` in mock mode → 302 `${PUBLIC_BASE_URL}/login?returnTo=…`. `returnTo` must be a relative path
  (`/…`, no `//`, no `\`, no control chars/whitespace), otherwise `/`.
- Callback failures redirect to `${PUBLIC_BASE_URL}/login?error=<login_expired|idp_error|login_failed|not_allowed|not_enabled>`.
  Login transaction (state, nonce, PKCE verifier, returnTo) = signed httpOnly cookie `schaffe_oidc`, Path = callback path, 10 min.
  Token endpoint auth: client_secret_post, none for a public client. Claims: id_token merged with UserInfo (UserInfo wins).
- `POST /api/auth/mock-login {email, returnTo?}` → `{ me, returnTo }` (+ session cookie); 400 unknown e-mail, 404 in oidc mode.
  Mock sessions have `sub = "mock:<email>"`.
- `POST /api/auth/logout` → `{ redirectUrl }`: oidc → `end_session_endpoint?post_logout_redirect_uri=${PUBLIC_BASE_URL}/login&client_id&id_token_hint`;
  mock → `${PUBLIC_BASE_URL}/login`. Idempotent.
- `GET /api/me` → `{ sub, personId, email, name, role, isAdmin, groups, authMethod: session|access_token|oidc_bearer|postgrest_bearer, expiresAt|null }`.
  `role` can be any `SchaffeRole` for mock-mode PostgREST bearers (e.g. `schaffe_service`).
- Sessions: `app_private.sessions.id` = SHA-256 of the random cookie token (DB dump ≠ usable sessions), `data.authMode`.
  Expiry slides (written at most once a minute), capped at created_at + max age; expired rows are deleted at startup and every 15 min.
- **CSRF**: every non-GET/HEAD/OPTIONS request without `Authorization: Bearer` that carries the session cookie or targets
  `/api/auth/*` needs `X-Requested-With: schaffe` **or** `Origin` = origin of `PUBLIC_BASE_URL` → else 403. The SPA should
  always send `X-Requested-With: schaffe` on writes.
- PostgREST JWT `sub`: `personId`, else `oidc:<sub>` (mock sessions: `mock:<email>`). Cached per session/bearer, re-minted
  when < 1/3 of the lifetime is left. In mock mode a valid PostgREST JWT Bearer is forwarded unchanged.
- Proxy also forwards `If-Match`/`If-None-Match` and returns `Preference-Applied`, `Content-Location`, `ETag`; a
  relative `Location`/`Content-Location` is rewritten to `/api/rest/…`. Upstream unreachable → 502.
- `/mcp`: `createMcpHttpHandler({ postgrestUrl })` from `@schaffe/mcp/http`, imported dynamically at startup; if the import
  fails the route is not registered (log line + `GET /api/health` → `mcp: false`). Fastify parses the JSON body, the
  route hijacks the reply and passes `(req.raw, res.raw, body, mintedJwt)`. The handler is stateless (POST only, GET/DELETE → 405).
- `GET /api/health` → `{ status: ok|degraded, authMode, mcp, checks: { database, postgrest } }`, 503 when degraded.
- Security headers on every response (nosniff, X-Frame-Options DENY, Referrer-Policy no-referrer, COOP/CORP same-origin,
  `Cache-Control: no-store` on /api, strict CSP except Swagger UI, HSTS when https). Logs redact cookies, authorization and
  `code`/`state`/token query parameters.
- OSS Deploy package and container image: `docs/10_oss_deploy_integration.md`.

## 8. MCP server (packages/mcp)

Exports `createSchaffeMcpServer(ctx: { postgrestUrl, token: () => Promise<string> })` and a stdio
entry (`pnpm mcp:stdio`, mints a `schaffe_service` JWT from `PGRST_JWT_SECRET`). All tools go through
PostgREST (API first), never directly to SQL. Tools (zod input schemas, read-only for milestone 1):
`search`, `list_people` (filters: status, worker_type, org_unit_id, location, q, limit/offset),
`get_person` (incl. memberships, reporting lines solid+dotted, direct reports, attributes),
`list_org_units` (kind, q), `get_org_unit` (parents, children, members, lead, headcount),
`get_org_unit_tree` (descendants), `get_management_chain`, `list_changes` (table, row_id, since, limit),
`headcount_timeline`.

## 9. Frontend (packages/frontend)

Vite on 6744, proxy `/api` + `/mcp` → 6743. All data via TanStack Query hitting `/api/rest/...`.
Ant Design 6, light + dark theme toggle, echarts for all charts. Routes:
- `/login` — oidc: with `returnTo` straight to the IdP, after a logout or an error "Sign in with {displayName}"; mock: demo-user cards
- `/` → redirect `/people`
- `/people` — global directory: KPI tiles (active, contractors, preboarding, leaving), headcount
  timeline chart (echarts) or, on switch, a map of people per country, filter bar (search, status, worker type, org unit, location), table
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
- Sidebar nav: Directory (People, Org units, Open positions), Development (Growth talks,
  OKRs, Goals), Administration (Change log; HR: Point in time, Settings; admins: Access and RBAC, a description of roles, rights and scopes kept by hand).
- `/admin/changes` (change log): global `api.change_log` timeline (the `ChangeHistory` component with `showSubject`: each
  entry names its person / unit; transactions are split per subject), area filter `?area=people|org|growth|okrs|goals|positions`
  (default directory = all non-growth tables). Visibility is the DB's (growth rows: HR and the actor only). Ctrl+K action
  "Go to change log"; screenshot `changes.png`.

### Implementation notes (frontend)

- Structure mirrors ossdeploy_com: code-based TanStack Router (`src/router.tsx`), pages in `src/app/<route>/page.tsx`,
  all HTTP in `src/api/*` (TanStack Query hooks, query keys in `api/keys.ts`, typed PostgREST helper `rest<T>()`), row
  types from `@schaffe/shared`. Details: `packages/frontend/README.md`.
- DAG layering: longest path over primary edges, **plus** secondary edges as constraints (target below source), so dashed
  matrix edges never point backwards (guilds whose secondary parent is a team land one layer further right). Rendered
  left-to-right (the leaf layer has ~45 units — too wide for top-down).
- People directory: status filter defaults to "current" (preboarding + active + leaving; alumni via the status filter).
  The org unit filter matches people with a current or upcoming membership anywhere in the unit's subtree
  (`memberships!inner` embed over `org_unit_descendants`), not only the primary unit. The End column is shown on ≥ 1600 px
  screens only (the status tag shows "Leaves/Left YYYY-MM-DD" anyway).
- Profile reporting graph shows the immediate neighbourhood (solid + dotted managers → person → solid + dotted reports,
  max 30 each); the full management chain is the breadcrumb above it.
- Dev without backend: `SCHAFFE_DEV_DIRECT=1` (`pnpm --filter @schaffe/frontend dev:direct`) proxies `/api/rest` to
  PostgREST with a `schaffe_hr` token from `pnpm local:jwt` and stubs the auth endpoints.
- Screenshots: `pnpm screenshots` (Playwright, on a demo company of its own with a fixed day) → `docs/screenshots/`.
- Growth talks UI (milestone 2): `/growth-talks` (`?tab=my|team|org`) and `/growth-talks/$talkId`; editability derived from
  `my_relation`; per-section autosave via `rpc/set_growth_talk_section` (debounced, never overwrites the other party);
  content read-only once the talk is no longer `scheduled`; "My team" = coverage rows with a non-null `depth`; org stats
  chart = stacked outcome bars + avg mood in a separate linked grid (no dual y-axis); profile history filters `growth_*`
  tables; screenshots sign in per shot (employee@ / manager@ / hr.admin@). Details: `packages/frontend/README.md`.

## 10. Milestone 2 — Growth talks

Recurring 1:1 development conversations between a person and a host (normally their solid
manager). Growth talks are **sensitive**: least-privilege visibility is a hard requirement.

### 10.1 Data model (schaffe schema, migration `20260201000001_growth_talks.ts`)

- `growth_talk_templates`: `name`, `description`, `sections jsonb` — ordered array of
  `{ key, title, prompt, owner: 'person'|'host'|'shared' }` (e.g. reflection, wins, strengths,
  development areas, career aspirations, wellbeing, feedback for the manager, agreed next steps),
  `is_default bool`, `archived bool`.
- `growth_talk_series` (the recurrence): `person_id`, `host_id` (FK people), `template_id`,
  `cadence` enum `monthly|bimonthly|quarterly|semiannual|annual`, `starts_on date`,
  `ends_on date null`, `preferred_duration_minutes int default 45`, `active bool`.
  At most one active series per (person_id, template_id). Check person≠host.
- `growth_talks` (occurrences): `series_id null` (ad-hoc talks allowed), `person_id`, `host_id`,
  `template_id`, `title`, `scheduled_at timestamptz`, `duration_minutes`,
  `status` enum `scheduled|completed|cancelled|missed`, `completed_at null`,
  `person_prep jsonb` (section key → text, written by the person),
  `host_prep jsonb` (written by the host), `shared_notes jsonb` (section key → text, both edit),
  `summary text`, `mood smallint null check 1..5` (person's self-rated mood/energy),
  `person_ack_at timestamptz null` (person acknowledged the summary).
- `growth_talk_action_items`: `talk_id`, `owner_id` (FK people), `title`, `details`, `due_date null`,
  `status` enum `open|done|dropped`, `done_at null`, `carried_over_from_id null` (FK self).
- `growth_talk_private_notes`: `talk_id`, `author_id` (FK people), `body text`. **Only the author**
  ever sees these — not HR, not the service role, not the change log content (audit trigger stores
  `{redacted: true}` instead of `body` for this table).

Recurrence: trigger on `growth_talks` — when a talk of an active series becomes `completed`,
`cancelled` or `missed` and the series has no future `scheduled` talk, insert the next one at
previous `scheduled_at` + cadence (same weekday/time), unless past `ends_on`. Inserting a new
series creates its first talk at `starts_on` (10:00 Europe/Berlin). When the next talk is created,
open action items of the previous talk are copied with `carried_over_from_id` set and the originals
stay open (UI shows them once, linked).
A talk `scheduled` more than 14 days in the past is reported as **overdue** (computed, not stored);
`api.mark_missed_talks()` (HR/service) flips such talks to `missed` (not run automatically in dev).

### 10.2 Visibility (RLS — enforced in the DB, not just the UI)

Let `me` = JWT `sub` as uuid (person id; non-person subs see nothing as participants).
- **Content** of a talk (prep, shared notes, summary, mood, action items):
  the person, the host, and the person's *current solid manager* (if different from host).
  `schaffe_hr` sees everything except private notes. `schaffe_service` (MCP stdio) sees metadata
  and action item titles but NOT prep/notes/summary/mood (separate view, see below).
- Prep (`person_prep`, `host_prep`) is visible only to its author until 3 days before
  `scheduled_at`; from then on to all content readers (CASE expressions in the view).
- **Metadata** (dates, status, overdue, cadence, host) is additionally visible to everyone in the
  person's solid management chain (skip-levels) — via `api.growth_talk_coverage` (security definer,
  filtered by chain) — so leaders can see coverage without reading content.
- **Writes** (role `schaffe_employee` and `schaffe_hr`):
  person: own `person_prep`, `shared_notes`, `mood`, `person_ack_at`, action items they own;
  host: `host_prep`, `shared_notes`, `summary`, `status`, `scheduled_at`, action items of the talk;
  the person's solid manager or HR: create/update/deactivate series (host must be a person);
  private notes: insert/update/delete only own (author_id = me).
  Column-level enforcement via `BEFORE UPDATE` trigger that rejects changes to columns the
  caller's relation to the talk does not permit (clear error message, SQLSTATE 42501).

### 10.3 API (api schema)

- `api.growth_talk_templates` (read all; write HR)
- `api.growth_talk_series` + `person_name`, `host_name`, `template_name`, `next_talk_id`,
  `next_scheduled_at`, `last_completed_at`
- `api.growth_talks` + `person_name`, `person_job_title`, `host_name`, `template_name`,
  `cadence`, `is_overdue`, `open_action_items`, `my_relation` (`person|host|manager|hr`);
  prep columns masked per 10.2.
- `api.growth_talk_action_items` + `owner_name`, `talk_scheduled_at`, `person_id`
- `api.growth_talk_private_notes` (own only)
- `api.growth_talk_coverage(org_unit_id uuid default null)` → setof
  `(person_id, display_name, job_title, primary_org_unit_name, manager_id, manager_name, cadence,
   last_completed_at, next_scheduled_at, is_overdue, days_since_last, has_series)` for current
  people (status active|leaving) visible to the caller: HR → all (optionally filtered by unit subtree);
  others → their solid reports at any depth.
- `api.growth_talk_stats(months int default 12, org_unit_id uuid default null)` → setof
  `(month date, completed int, cancelled int, missed int, scheduled int, avg_mood numeric)` over the
  same visibility scope.
- `api.start_growth_series(person_id uuid, cadence, template_id uuid default null, starts_on date default null, host_id uuid default null)`
  convenience RPC (defaults: default template, next Monday, current solid manager).
- `api.complete_growth_talk(talk_id uuid, summary text default null)` → returns next talk id.

### 10.4 Mock data

- 3 templates: "Quarterly growth conversation" (default), "Monthly check-in" (short), "Annual
  development review" (long, incl. career aspirations + compensation-free goals reflection).
- ~85 % of current employees (not contractors) have an active series with their solid manager
  (mostly quarterly, ~20 % monthly check-ins, leads additionally annual), history back up to
  2 years with realistic completion (≈80 % completed, 8 % cancelled, 12 % missed), realistic
  multi-sentence notes from phrase banks (English), moods, action items (mix open/done/dropped,
  some carried over). ~10 % of people are overdue; demo users must have rich data:
  `employee@` has 6+ past talks with notes and open action items and a talk in 5 days;
  `manager@` hosts talks for his reports, has 2–3 overdue reports, one talk today.
  Private notes for some talks (authored by hosts).
- Seed history should also appear in the change log (as hosts/persons, backdated).

### 10.5 MCP tools (read-only, through PostgREST, service role sees metadata only)

`list_growth_talks` (person, host, status, from/to, overdue), `get_growth_talk` (metadata,
action items; content only if the token is allowed), `growth_talk_coverage`, `list_action_items`.

Implemented in `packages/mcp/src/growth.ts` (details: `packages/mcp/README.md`): `list_growth_talks`, `get_growth_talk`,
`growth_talk_coverage` (summary counts over the scope + filtered, capped rows), `growth_talk_stats` (monthly points +
totals / completion rate) and `list_action_items` (`latest_only` default: carried-over chains listed once, via an
anti-join on `carried_over_from_id`). Lists use the `_meta` views only; `get_growth_talk` tries `api.growth_talks` and
falls back to `growth_talks_meta` on 403 / no row (`content_visible: false`, note "content not visible to this caller").
Private notes are never read. Over HTTP the end user's token applies (e.g. `employee@` gets the content of her own talks).

### 10.6 Frontend

- Sidebar: "Growth talks" enabled (badge with count of my overdue/upcoming-in-7-days).
- `/growth-talks` tabs: **My talks** (upcoming card with countdown + prep CTA, history timeline,
  my open action items), **My team** (only if I have reports: coverage table of direct + indirect
  reports with last/next/overdue, cadence, "Start series" / "Schedule now" actions, filter
  direct/all), **Organisation** (HR only: KPI tiles coverage %, overdue count, talks this quarter,
  avg mood; echarts: monthly completed/cancelled/missed stacked bars + avg mood line; coverage by
  division bar chart; overdue table with unit filter).
- `/growth-talks/$talkId`: header (person ↔ host, date, status, cadence, template), agenda by
  template sections; each section shows person prep / host prep / shared notes side by side with
  autosave (debounced PATCH, optimistic, "Saved" indicator), fields read-only when not permitted;
  mood picker (person only); action items (add/edit/check off, owner, due date; carried-over badge);
  private notes panel (lock icon, "only you can see this"); "Complete talk" (host) → summary modal →
  navigates to next scheduled talk; previous/next talk navigation in the series.
- Series dialog (manager/HR): person, host, cadence, template, start date.
- Person profile: "Growth talks" card (last, next, cadence, overdue tag; link) — only rendered if
  the API returns data (RLS decides).
- Ctrl+K: action "Go to growth talks", and people results get a secondary action "Growth talks".
- Screenshots: growth-talks-my.png, growth-talks-team.png, growth-talks-org.png, growth-talk.png
  (as employee@ for my/talk, manager@ for team, hr.admin@ for org).

### Implementation notes (growth talks DB — binding for backend / MCP / frontend)

- Migration `20260201000001_growth_talks.ts`. Enums `schaffe.growth_cadence`, `growth_talk_status`,
  `growth_action_item_status`; section owner (`person|host|shared`) lives in the template jsonb (validated by a check
  function). Text maps (`person_prep`, `host_prep`, `shared_notes`) are `{section_key: text}` objects, default `{}`.
  Constraints: `completed_at` is set iff status = completed, `done_at` iff item status ≠ open (both trigger-maintained);
  at most one default template; at most one *active* series per (person, template).
- Helpers: `schaffe.current_person_id()` (uuid JWT sub, else null), `request_role()` (JWT role, else current role — also
  correct inside security definer functions), `is_hr()`, `solid_manager_of(p)`, `is_solid_manager_of(m, p)` (current solid
  line), `growth_talk_relation(person, host)` → `person|host|manager|hr|null` (in this precedence), all STABLE with
  pinned `search_path`. `schaffe.growth_scope(org_unit_id)` = visibility scope of coverage/stats.
- **Views** (all `security_invoker`): `api.growth_talk_templates`, `api.growth_talk_series` (auto-updatable),
  `api.growth_talks` (INSTEAD OF insert/update/delete trigger → writes the base table with the caller's rights; only
  columns whose value changed in the PATCH are written, so masked prep columns are never overwritten),
  `api.growth_talks_meta` (no prep/notes/summary/mood), `api.growth_talk_action_items` (auto-updatable),
  `api.growth_talk_action_items_meta` (no `details`), `api.growth_talk_private_notes` (auto-updatable, own rows only).
  Additive columns: `growth_talks.prep_shared_at` (= scheduled_at − 3 days), `growth_talk_action_items.host_id`,
  coverage `primary_org_unit_id`, `next_talk_id`, `host_id`, `host_name`, `depth` (1 = direct report, null for HR/service
  rows outside the caller's own tree). Masked prep = `null` (not `{}`).
- **Service masking**: `schaffe_service` has *column-level* SELECT grants on `schaffe.growth_talks` (no prep, notes,
  summary, mood) and `schaffe.growth_talk_action_items` (no details), and is granted only the `*_meta` views, templates,
  series, coverage and stats (avg_mood = null for the service). `api.growth_talks`, `api.growth_talk_action_items`,
  `api.growth_talk_private_notes` → 403 for the service. MCP must use the `_meta` views.
- **RLS / write matrix** (base tables; HR = role schaffe_hr; relation as above):

  | table | read | insert | update | delete |
  |---|---|---|---|---|
  | templates | all roles | HR | HR | HR |
  | series | person, host, current solid manager; HR + service all | current solid manager, HR | current solid manager, HR | HR |
  | talks | relation ≠ null; HR + service (meta columns) all | host = me or current solid manager of person, HR | relation ≠ null + column check | HR |
  | action items | talk visible; HR + service (no details) all | host: any owner of {person, host}; person: owner = me | same as insert | same as insert |
  | private notes | author only (also for HR) | author = me and relation ∈ person/host/manager | author only | author only |

  Column check (BEFORE INSERT/UPDATE on talks, SQLSTATE 42501 → PostgREST 403, message names the columns):
  person → person_prep, shared_notes, mood, person_ack_at; host → host_prep, shared_notes, summary, status, scheduled_at,
  duration_minutes, title; manager (non-host) and HR → **metadata only** (status, scheduled_at, duration_minutes, title,
  host_id) — HR reads all content but cannot write it. person_id/series_id/template_id are immutable. On INSERT the
  content columns must be empty unless the relation may write them. Direct DB sessions (seed) and internal security
  definer paths (recurrence, series changes, `mark_missed_talks`) are trusted.
  Action item owner must be the person or the host of the talk (23514).
- **Recurrence**: next talk = previous scheduled_at + k × cadence (smallest k whose date is in the future — so a late
  completion / `mark_missed_talks` never creates an already-overdue talk), same weekday (±3 days) and local time
  (Europe/Berlin); created only if the series is active, has no later scheduled talk and the date is ≤ ends_on.
  It is inserted with the actor who completed/cancelled/missed the previous talk. Series insert → first talk at
  starts_on 10:00 Berlin. Series deactivated → its future scheduled talks are cancelled; reactivated without a scheduled
  talk → next occurrence (or next Monday); host changed → scheduled talks move to the new host.
  Carried-over items: open items are copied (originals stay open); afterwards edits of status/title/details/due/owner
  **propagate along the `carried_over_from_id` chain** (both directions), so a carried item has one state everywhere.
- **Audit**: `audit.log_change()` (replaced, restored by down) stores `body: {"redacted": true}` for private notes
  (old and new; `changed_fields` still lists `body`), and sets `subject_person_id` of action items to the talk's person
  (private notes: null). RLS on `audit.change_log`: rows of `growth_talk*` tables are visible only to schaffe_hr
  (except private notes) and to the actor of the change; never to the service role. Non-growth rows unchanged.
  Note for the frontend: HR person histories (`subject_person_id`) now include `growth_talks`/`growth_talk_series`/
  `growth_talk_action_items` rows — filter by `table_name` if the profile history should stay directory-only.
- **RPCs**: `start_growth_series(person_id, cadence, template_id?, starts_on?, host_id?)` → `api.growth_talk_series` row
  (invoker; 42501 unless current solid manager or HR; 22023 without manager/default template);
  `complete_growth_talk(talk_id, summary?)` → next talk uuid | null (invoker: summary needs host; P0002 not found,
  22023 not scheduled); `set_growth_talk_section(talk_id, field, section_key, body)` → updated jsonb (additive: per-section
  autosave without overwriting the other party's sections; body null removes the key; same permissions as PATCH);
  `mark_missed_talks()` → int (HR/service); `growth_talk_coverage(org_unit_id?)`, `growth_talk_stats(months?, org_unit_id?)`
  (security definer). Coverage/stats scope: current people (active|leaving) **excluding contractors**; HR and service →
  all, others → solid reports at any depth; `org_unit_id` filters by the *current primary* membership in the unit's subtree.
  Coverage `cadence` = most frequent active series; `next_*` = earliest scheduled talk (may be overdue). Stats month =
  month of scheduled_at (Berlin); `avg_mood` (completed talks) is null for the service and, for non-HR, when < 3 ratings.
  PostgREST representation of a series POST/PATCH is computed before the AFTER trigger → re-read `next_talk_id`.
- **Mock** (`packages/db/src/mock/growth.ts`, `growth-data.ts`): ~650 series, ~4.4k talks (≈80 % completed, 8 % cancelled,
  12 % missed of the past ones), ~8k action items, ~600 private notes, coverage ≈ 86 %, overdue ≈ 10–11 %; monthly
  check-ins have ~1 year of history, the rest up to 2 years; leads also have an annual review. Applied as ~27k events by
  hosts / persons / hr.admin (missed) through a temp plpgsql function, so the change log is backdated with real actors.
  Demo: `employee@` — ended quarterly series with the previous manager (Integrations, until the team move) + quarterly
  series with `manager@` (9 completed talks with full notes, a cancelled one, open carried-over items, next talk in
  5 days at 10:00 with own prep and hidden host prep); `manager@` — hosts ~20 reports, exactly 3 overdue, one talk today
  15:00 (both preps). Find ids via `api.growth_talks?person_id=eq.<id>` — they are deterministic per day.

## 11. Milestone 3 — OKRs

> Since milestone 5 (§14) the app calls these **OKRs** (`/okrs`, MCP `list_okrs` / `get_okr`). The tables, views and columns below were renamed
> as well: `goals` → `okrs`, `goal_key_results` → `okr_key_results`, `goal_shares` → `okr_shares`, `goal_id` → `okr_id` (§14.3).

Goals (objectives) with measurable key results, per year / quarter / month, owned by a person or an org unit,
aligned in a tree: **top-down** = a manager / unit lead creates a goal for a report or a sub-unit under their own
goal; **bottom-up** = a person creates their own goal and aligns it to a goal above. Visibility per goal:
public / shared / private, enforced in the database. Not in scope: approval workflow for bottom-up goals, check-in
history (the change log has every value change), progress roll-up from child goals, goal templates.

### 11.1 Data model (schaffe schema, migration `20260301000001_goals.ts`)

- Enums `goal_period` (`year|quarter|month`), `goal_visibility` (`public|shared|private`),
  `goal_status` (`active|achieved|missed|cancelled`).
- `goals`: `title`, `description null`, `period`, `period_start date` (first day of the year / quarter / month —
  check), `period_end date` (generated: last day), exactly one of `owner_person_id` / `owner_org_unit_id`,
  `parent_id null` (FK self, on delete set null; alignment), `visibility` (default `public`), `status` (default
  `active`), `created_by uuid null default current_person_id()`. A parent's period must contain the child's period;
  no cycles (trigger, 23514).
- `goal_key_results`: `goal_id` (cascade), `title`, `start_value numeric default 0`, `target_value numeric`
  (≠ start), `current_value numeric default 0`, `unit text null` (e.g. `%`, `EUR`, `customers`), `sort_order int`.
  Progress = `(current − start) / (target − start)` clamped to 0..1 (works for decreasing targets).
- `goal_shares`: `(goal_id, person_id)` primary key — the named readers of a `shared` goal.

### 11.2 Visibility and writes (RLS)

`schaffe.goal_access(goal)` → the caller's relation, first match wins:
`owner` (owner person = me; unit goal: current lead/deputy of the unit) · `manager` (current solid manager of the
owner person; unit goal: lead/deputy of an ancestor unit) · `creator` (created_by = me) · `shared` (listed in
goal_shares, visibility ≠ private) · `hr` (schaffe_hr, visibility ≠ private) · `public` (visibility = public, every
role incl. schaffe_service) · null = invisible.
- **private**: owner, creator (and the unit's leads for unit goals) — not the manager, not HR.
- **shared**: + manager, + named people, + HR. **public**: everyone.
- Edit (goal, its key results, its shares; delete): access ∈ owner|manager|creator, or HR unless private.
  Insert: the new row must be editable by the caller (own goal, report's goal, goal of a unit I lead or of a unit
  below it; HR any). The parent must be visible to the caller. schaffe_service is read-only.
- Change log: goal rows (`goal*` tables) are visible only while the goal is visible to the caller, and to the
  actor of the change. `subject_person_id` = owner person, `subject_org_unit_id` = owner unit (also for key results
  and shares).

### 11.3 API (api schema)

- `api.goals` (auto-updatable) + `owner_kind` (`person|org_unit`), `owner_name`, `parent_title`, `progress`
  (avg of the key results, null without — stored, maintained by a trigger), `key_result_count`, `my_access`,
  `can_edit`.
- `api.goal_key_results` (auto-updatable) + `progress`. `api.goal_shares` (auto-updatable) + `person_name`.
- No RPCs: the frontend loads the goals of a period and builds the alignment tree itself.

### 11.4 Mock data

Few on purpose, about 30: three company OKRs for the year (footprint, LiDAR range, cost), one per department for this and the last quarter aligned
to them, one for two of the teams, and one for about every tenth person. The demo employee has four (public, shared, private, and one of last quarter).

### 11.5 MCP tools

`list_goals` (period/date, owner person, owner unit, parent, status, q) and `get_goal` (goal, key results, parent,
children). The service role sees public goals only; over HTTP the user's token decides.

### 11.6 Frontend

- Sidebar: "Goals & OKRs" enabled (Development). `/goals?period=2026-Q4&scope=mine|team|all` — period picker
  (year / quarter / month), scope: **Mine** (owner = me), **Team** (my reports' goals and goals of units I lead),
  **All** (everything visible) — rendered as the alignment tree (progress bar, owner, visibility icon, status),
  "New goal" modal (title, description, period, owner person / unit, parent, visibility, key results; shares are
  managed on the goal page).
- `/goals/$goalId`: header, progress, key results (inline current value edit for editors, add / remove),
  description, parent and children, shares, edit / delete.
- Person profile: "Goals" card (visible goals whose period contains today, only if any). Ctrl+K "Go to goals".
  "My team" = `my_access = manager`, or unit goals with `my_access = owner` (decided by the database).
- Change log: area `goals`, goal rows described in sentences. Screenshots `okrs.png`, `okr.png`.

### Implementation notes (goals DB — binding for MCP / frontend)

- Migration `20260301000001_goals.ts` (`GOAL_TABLES`). The access rule is one SQL expression (`goalAccessSql` in the
  migration) used by the goals policies, `api.goals.my_access / can_edit` and `schaffe.goal_access(...)`; it tests the
  owner against id sets of the caller — `my_report_ids()`, `my_led_unit_ids()`, `my_led_subunit_ids()` (any edge type,
  transitively), `my_shared_goal_ids()` (security definer) — as uncorrelated sub-selects, so they are computed once per
  query. Also `goal_access_by_id(id)`, `goal_access_can_edit(access)` (owner|manager|creator|hr), `key_result_progress`.
- **Performance (measured on the mock, ~2k goals)**: per-row access *functions* in RLS made the change log take seconds.
  Key results / shares policies use a per-row `exists` on the goal (a primary-key lookup under the goals RLS); the
  change log uses `goal_id in (select id from goals)` (once per query — it is not nested in a correlated sub-select).
  `goals.progress` / `key_result_count` are stored and maintained by `schaffe.goal_rollup()` (AFTER trigger on key
  results; callers cannot write them; the audit ignores them), so `api.goals` has no correlated sub-selects on key
  results. Child counts are not in the view (lists build the tree client-side).
- **Insert / owner change**: "creator" does not count — the caller must be owner, manager or HR for the *new* owner
  (RLS `goals_insert` passes `created_by = null`; the BEFORE trigger raises 42501 on an owner change).
  `created_by` is always set by the trigger (immutable). An invisible parent is reported as missing (23503); period
  containment and cycles → 23514 (also when a parent's period change would leave children outside).
- Change-log RLS: `goal%` rows need `schaffe.change_log_goal_visible(...)` (goal id = `row_id` for `goals` and
  `goal_shares` — audited with id column `goal_id` — else `data->>goal_id`), or the caller as actor.
  `audit.log_change()` sets the subject to the goal's owner for all three tables.
- Default visibility of a POST is `public` — the UI defaults personal goals to `shared`.
- Mock (`packages/db/src/mock/goals.ts`): ~2k goals (≈1.9k personal, ≈170 private), ~3.6k key results, ~500 shares,
  ~17k backdated events (creator inserts, owner / unit lead check-ins, final status 3 days after the period).
  `employee@`: 2 goals last quarter, 3 this quarter (public aligned to a team goal, shared top-down by `manager@`,
  private).
- Frontend change-log filters (directory area, person / unit history) list the directory tables explicitly.

## 12. Milestone 4 — Open positions

Positions the company wants to fill, per org unit, where they are published, and a public career page. Not in scope: applicants (they apply
by link or e-mail; a form would store their data and needs its own plan), salary ranges, several openings per position, approval steps beyond
draft → open, sending ads to job boards, hits in `api.search`.

### 12.1 Data model (schaffe schema, migrations `20260501000001_positions.ts`, `20261230000002_careers.ts`)

- Enum `position_status` (`draft|open|on_hold|filled|cancelled`).
- `positions`: `title`, `org_unit_id`, `hiring_manager_id null`, `worker_type`, `location null` (city or `Remote`), `country_code null`,
  `description null` (Markdown), `target_start_date null`, `status`, `opened_on` (day of the first opening, set by a trigger),
  `filled_by_person_id null` (only while `filled`), `job_url null` (https, where to apply), `contact_email null`, `ads`, `external`.
- `ads`: `[{board, url}]`, where HR has placed an ad by hand. Any board, each once; `url` is https or null until known (`valid_ads`).
- `external`: announced to outsiders too. Off at first; needs a description, a location and `job_url` or `contact_email` (check).

### 12.2 Visibility and writes (RLS)

- **Read**: open positions everyone (service role included); other statuses HR, the hiring manager, leads / deputies of the unit or
  of a unit above. The change log follows the position.
- **Write**: leads / deputies create, edit and delete *drafts* in their units that are internal and have no ads; everything else (opening,
  announcing, ads, closing) is HR's. A PATCH the caller may not make returns no row (200, empty) or 403.

### 12.3 Career page (public)

- `/careers` and `/careers/<id>` need no sign-in. They read `GET /api/careers` and `GET /api/careers/:id` (backend), the only data outsiders get;
  PostgREST stays closed to them.
- Listed are positions that are open and external, while the features `careers` (off at first) and `positions` are on. Anything else is a 404, the
  same as an unknown id.
- Fields: `careerJobSchema`, nothing more: no hiring manager, no ids of units or people, no history. The id of the position is in the address.
  The day it was opened is public because search engines require it.
- Search engines: the pages carry `JobPosting` data. The backend leaves out the `noindex` tag of `index.html` for `/careers` only.
- OSS Deploy stops idle installations; a visitor has to wake them.

The XML feeds for LinkedIn, StepStone and Indeed were removed on 30 December 2026: each board demands a contract, and none was ever tested.

### 12.4 Mock data

About ten positions: every team with a preboarding person has a filled one, others are open, draft, on hold or cancelled. Those with ads are external.
Demo: `manager@`'s team has an open position on LinkedIn and StepStone, and a draft. The career page is on.

### 12.5 MCP and frontend

- Tool `list_positions` (status, unit subtree, worker type, location, q, or one `position_id`).
- `/positions` (list, unit and text filter), `/positions/$positionId` (details, ads, history, edit, delete), card on the org unit page,
  Ctrl+K action, change log area `positions`. A closed position with ads reminds HR to take them down.

## 13. Directory at a point in time

Requirements: `specs/03-point-in-time.md`. Migration `20260601000001_directory_as_of.ts`.

- `schaffe.rows_as_of(table_name, as_of)` → the rows of a table with an `id` column as recorded at an instant (latest change-log entry per
  row; deleted rows left out).
- `api.directory_as_of(as_of timestamptz)` → one row per employed person and valid membership: person, role, unit, nearest department and
  division (primary edges of that instant), solid manager. `schaffe_hr` and `schaffe_service` only; future or null → 22023.
- MCP tool `directory_as_of`; page `/admin/point-in-time?at=YYYY-MM-DDTHH:mm:ssZ` (HR, times in UTC, CSV export).
- It depends on complete change-log rows: whoever changes `audit.log_change()` or prunes the log must keep that in mind.

## 14. Milestone 5 — OKRs and goals separated

Migration `20260701000001_okrs_and_bonus_goals.ts`. An OKR is an `okr` in the database and API; a goal of the app is a `bonus_goal`.
Not in scope: calculation of the payment, locking after payout, reminders, an MCP tool for goals.

### 14.1 OKRs

- `okrs.key` = `<period>-<unit code>-<number>` (`2026-BFS-1`, `2026-Q4-ENG-3`, `2026-12-CS-PS-1`): the unit that owns the OKR, or the primary
  unit of the owner (`NA` without one). Set by a trigger; numbers count per period and unit and are not reused. The key changes only when the
  OKR gets another period or owner.
- `okrs.confidence`: `on_track|at_risk|off_track`, null = not rated; set by everyone who can edit the OKR.
- `api.okrs.unit_id`: the owner unit or the current primary unit of the owner.
- `/okrs` opens with the company: its OKRs and those of the units directly below, aligned OKRs to drill down. Any other
  unit also shows the OKRs of its people. Owner filter: `me` = `my_access =
  owner` (own, or of a unit I lead); `below` = also `my_access = manager` and everything aligned to one of these.

### 14.2 Goals tied to bonus payments

- `bonus_goals`: `person_id`, `title`, `description`, `period` (default year), `weight` (percent), `okr_ids` (referenced OKRs; OKRs know nothing about
  goals), `achievement` (percent, null = not rated), `acknowledged_at`. `bonus_goal_limits`: `min_percent` and
  `max_percent` per person, 0 to 100 without a row (`20261229000009_bonus_minimum_and_shared_goals.ts`); an achievement outside is rejected.
- **Shared goals**: a goal given to several employees is one row each with the same `shared_id`. On a change the line manager decides: for all
  copies (only the changed fields), or for one person, whose goal then gets a `shared_id` of its own and keeps the old one in `forked_from`; achievement and acknowledgement stay per person. An employee does not see who else has the goal.
- **Read**: the person, their current solid manager, HR. The change log follows the same rule. Not the service role.
- **Write**: the current solid manager only. HR sets the limits. The person acknowledges all goals of a period at once through
  `rpc/acknowledge_bonus_goals` with the `id` and `updated_at` of each (`20261229000010_acknowledge_goals_of_period.ts`).
- A new or deleted goal and a change of anything but the achievement remove the acknowledgement of all goals of the period. The achievement can be recorded before the acknowledgement.
- **Reporting periods** (`goal_periods`, `20261229000011_goal_periods.ts`): a line manager creates a period (year, quarter or month) and then adds goals in it.
  The page offers only created periods and those with goals; a period without goals can be removed. A goal does not move to another period.
- **Status** per person and period: to be discussed, not acknowledged yet, acknowledged; below it the talk of the period from the growth talks
  (year: annual, quarter: quarterly, month: monthly cadence, scheduled within the period).
- **Meeting view** (`/goals?meeting=<person id>`): the manager's page with one report's goals only, without navigation and search; nothing on it
  names other employees (copies, OKR owners). It is a display filter, the manager's rights do not change.
- **Weights** of a person's goals in one period must add up to 100 % (triggers `bonus_goals_complete`, `bonus_goals_weights`). Goals are entered one
  by one, so an incomplete set can be saved; until it is complete its goals can be neither acknowledged nor rated (23514).

### 14.3 Rename

Migration `20260801000001_rename_okrs_weights.ts`; breaking for API clients (`/api/rest/goals` is gone). `goal_period` is shared by both and keeps its
name. The change log is append-only: older entries keep `goals`, `goal_key_results`, `goal_shares` and `goal_id`, so readers must accept both.

## 15. Growth talks without mood

Migration `20260901000001_drop_talk_mood.ts` removes the self-rated mood of §10: `growth_talks.mood` and `growth_talk_stats().avg_mood` are gone
(breaking for API clients) and the ratings are deleted. `20260901000002_erase_mood_from_change_log.ts` also erases
the values from the change log, a one-off exception to append-only: every entry stays, and `changed_fields` may still name `mood`.

## 16. Timeline of a person

Migration `20261001000001_leave_and_retirement.ts`; no new tables, the timeline is built from dated records (`lib/timeline.ts`).

- Attributes: `employment_level` (percent), `parental_leave` (true from the first to the last day), `retirement_date` (planned). HR records them through
  `/api/rest/person_attributes`. Their keys are fixed: the timeline and the access rule refer to them.
- `out_of_office` (true from the first to the last day) is for every absence that is no parental leave; it never has a reason.
- **Read** (migration `20261002000001_planned_changes.ts`): the person, the current solid managers above them, direct and transitive, and HR see
  everything. Colleagues and the service role see neither absences, retirement date and leaving reason nor planned changes.
- `api.people.out_of_office`: absent today, for whatever reason; the only thing colleagues see of an absence.
- **Planned changes**: records with a future `valid_from` (unless they start with the employment), a `valid_to` or `end_date` that has not passed
  (null, status `active` instead of `leaving`), change-log entries with such dates.
- The views `people`, `memberships`, `reporting_lines` and `person_attributes` are therefore written through `schaffe.write_through_view()`; they do not
  support upserts (`on_conflict`).
- `/people/$personId?tab=timeline`: one line with start, capacity, primary unit and solid manager changes, leaving and retirement date annotated above and below, leave marked on the line; the same events as a
  table. What lies after today is marked as planned (muted, dashed line, hollow dots, label). Other memberships and dotted lines stay on the Organisation tab.

## 17. Retention and erasure

Requirements: `specs/04-retention-and-erasure.md`. Migration `20261101000001_retention_and_erasure.ts`.

- `retention_periods(kind, months)`: `people|growth_talks|okrs|bonus_goals`, null = keep (the default). Counted from the last day, `people` from the
  end of that year. HR sets `months`; a change takes effect after one day.
- The backend runs `schaffe.retention_due()` and `schaffe.apply_retention(kind, person_id)` with the session cleanup (every 15 minutes), one transaction per
  person and kind. `retention_runs(run_on, kind, people, deleted_rows)` counts.
- `rpc/request_erasure(person_id)`, then `rpc/erase_person(person_id)` by another HR user (same user → 42501). `erasure_requests` keeps both users
  and the pseudonym; HR deletes an open request to withdraw it.
- `schaffe.erase_person()` replaces the row in `people` by an anonymous one with a new id, moves memberships, reporting lines and hosted talks to it, deletes the
  rest by cascade and rewrites the change log. **A new table that refers to people** is erased by `on delete cascade`; its texts in the
  log are erased if the entries have the person as subject, which `audit.log_change()` decides.
- `/admin/settings?tab=retention` (HR): open requests, periods, runs. "Request erasure" is on the page of a person who has left.

## 18. Trainings

SCORM courses, assigned to org units, with a dashboard for line managers and HR. Migration `20261201000001_trainings.ts`.

### 18.1 Data

```mermaid
erDiagram
  trainings ||--o{ training_assignments : "assigned to a unit"
  org_units ||--o{ training_assignments : ""
  training_assignments ||--o{ training_records : "one per person"
  people ||--o{ training_records : "has to do"
  trainings ||--o{ training_attempts : ""
  people ||--o{ training_attempts : "evidence"
  trainings ||--o| scorm_packages : "app_private"
  scorm_packages ||--o{ scorm_files : ""
  training_attempts ||--o| scorm_states : "bookmark"
```

- **Assignment** = training, org unit, `include_subunits`, `due_on`. Everybody with a current membership in the units counts, contractors too.
- `schaffe.sync_training_records()` keeps **one record per person and assignment**: on every change of an assignment and every 15 minutes with the
  session cleanup. Who joins later gets the same number of days. Who leaves the unit or the company drops out of the dashboard (`ended_on`).
- A pass counts if it is not older than the assignment. **Repeat a training by assigning it again**; there is no automatic recurrence.
- `training_attempts` is the evidence and survives the assignment. A training with attempts cannot be deleted (409).
- `status` of a record: `completed`, `past_due` (`due_on` is before today) or `pending`.

### 18.2 Who sees what

| | person | line managers above, direct and transitive | HR |
|---|---|---|---|
| records: what, until when, completed when | own | everybody below them | all |
| attempts and scores | own | no | all |
| trainings, assignments | read | read | write |

Nobody can write results through the API. The service role (MCP) sees none of it.

### 18.3 API

- Views `trainings`, `training_assignments`, `training_records`.
- `rpc/training_compliance(org_unit_id)`: totals per training. `rpc/training_trend(weeks, org_unit_id, training_id)`: pending and past due at the end
  of each week, computed from the records. Both leave out the caller, unless HR.
- `PUT /api/trainings/:id/package` (HR): the zip, SCORM 1.2 or 2004 with exactly one lesson (SCO), up to 100 MB, 200 MB unpacked, 5000 files. The
  files are in Postgres and thus in the backup.
- `POST /api/trainings/:id/launch` → `{ url }` of the player, with a signed token for this attempt.

### 18.4 Courses are foreign code

They run on `SCORM_BASE_URL`, a **host name of its own** answered by the same process: `/scorm/*` exists only there, and nothing else does. A course can
therefore not call the API as the user. It cannot load anything from other hosts (Content-Security-Policy). Prefer another
domain: a subdomain of the app could set cookies for it. Without `SCORM_BASE_URL`, starting a course answers 503.

The course itself reports the result from the browser; that is how SCORM works. Someone who knows how can report a pass without
taking the course. A mastery score in the package takes precedence over the status the course reports.

### 18.5 Mock data

Four small courses, assigned to the company, Engineering and People & Culture. `employee@` has open ones, two of them past due.

`pnpm mock:courses` (`packages/backend/scripts/mock-courses.ts`) adds five real ones through the same import as an upload, assigned to the company and due in 30 days: Top tips for staff
(NCSC), Workplace IT security essentials and Ergonomics awareness (FreeSCORM), Secure code development, and a joke course with a quiz. They come from four
different course tools, SCORM 1.2 and 2004. They are not in the repository; source and licence stand in the script and in the description of each training.

### 18.6 Pages

`/trainings`: my trainings; `?tab=compliance` for people with reports ("My team") and HR; `?tab=courses` for HR. `/trainings/$trainingId` runs the course.
"Assign training" is on the page of an org unit too (HR).

## 19. Features that can be switched off

Migration `20261229000001_features.ts`. `/admin/settings` (HR) switches growth talks, OKRs, goals, trainings, open positions, the career page and job titles on and off for everyone;
people and org units are always on. All but the career page are on at first.

- `features(key, enabled)`: everyone reads it, HR updates `enabled`, changes are in the change log.
- Off hides the navigation, pages, search actions and cards in the frontend (`useFeatures`). **It is not an access control**: data stays, and the REST API and
  MCP server still answer within the usual permissions.
- The career page (`careers`, `20261230000002_careers.ts`) is public and off at first. The backend checks it, so off means a 404. It is off as well while
  open positions are off, because nobody could close a position in the app any more.

## 20. Org units, people and jobs

- **Org units** (`20261229000002_org_unit_changes.ts`): HR adds and removes units with an effective date (`add_org_unit`, `remove_org_unit`). A unit with
  sub-units, members or positions to fill cannot be removed. Only HR sees planned changes. `org_units_as_of(on_date)` answers for today and the past.
  `purpose` says why a unit exists.
- **Locations** (`/locations`; table `workplaces`, `20261229000003_workplaces_and_job_titles.ts`, `20261229000007_legal_entities.ts`, `20261229000008_workplace_address.ts`, `20261231000001_workplace_tags.ts`): address, coordinates for the map, the legal entity and free tags, by the name in `people.location`. HR adds, edits and deletes; there is no foreign key, so people keep the name of a deleted one. `Remote` has none.
- **Job titles**: what a title entails, by the name in `people.job_title`.
- **Career levels** (`20261229000006_career_levels.ts`): the words in front of a job (`Senior Backend Engineer`), lowest first; HR replaces the list with
  `set_career_levels`. `lib/career-ladder.ts` splits titles by it, nothing is stored per person. A level's text adds to the text of the job.
- **New people** (`20261229000004_add_person.ts`): `add_person` creates person, membership and reporting line together. HR only.
- **Job descriptions** (`20261229000005_job_descriptions.ts`): attribute `job_description` of a person. HR writes it, everyone reads it, erasure removes it.
- **Job posting of a person**: the position with `filled_by_person_id`; visible as in §12.2, i.e. not to every colleague.
- **Markdown**: job descriptions, job titles and postings. `renderMarkdown` in `@schaffe/shared` escapes HTML; the career page uses it too.

## 21. Deadlines of growth talks

Computed in the frontend, nothing is stored: prep is due when it is shared (3 days before the talk), the host's summary 14 days after the talk (then the talk
counts as overdue), the acknowledgement 14 days after completion, action items on their due date. "My talks" shows the next one; they are not on `/deadlines` (§22), which has only what HR sets.

## 22. Company deadlines (`/deadlines`)

Migration `20261230000001_deadlines.ts`; steps and processes in `packages/shared/src/deadlines.ts`.

- **`schaffe.deadlines`**: one row per `period` (the year it is about), `level` and `step`, with an optional start and a due date. **Level** = number of current solid reporting lines up to the
  top: 0 has no manager. Evaluation goes top-down, so levels have different dates.
- **Who sees what (RLS):** everyone the dates of their own level, line managers also those of the level below, HR all. Only HR writes. `api.my_deadlines()` says whether a date is about
  the caller (`me`) or about their direct reports; the page then keeps the steps the caller has to do.
- **Order:** a step before the previous one is due, a level before the one above is done, or too little time between two levels (`deadline_settings.buffer_days`, preset 14) gives HR
  a warning in the dialog (`lib/deadlines.ts`) and is saved all the same. The database refuses only an end before its own start.
- **Growth talks** have no order between levels.
- **`schaffe.custom_deadlines`** (`20261231000002_custom_deadlines.ts`): deadlines outside the four processes, with title, optional description, optional start and due date, for the whole
  company: no level, no period. Everybody reads, HR writes.
- Changes of deadlines are not in the change log.
- The forms (evaluation, self-evaluation, proposals) do not exist yet: only their deadlines do.

## 23. Access tokens, command line, sign-in of AI assistants

Migration `20261230000003_access_tokens.ts`; backend `lib/tokens.ts`, `lib/oauth-client.ts`, `routes/tokens.ts`; SPA `/access-tokens` and `/connect`; `packages/cli`.

- **Tokens** (`app_private.access_tokens`): `schaffe_` + 256 random bits, stored as SHA-256, 90 days unless chosen otherwise (at most 365). Kinds: `personal` and `cli` for
  everything, `mcp` only for `/mcp`. Only a session can create and list tokens; a token can only revoke itself.
- **Rights**: role and groups are copied from the session and renewed at every sign-in of the owner; no permission to sign in any more deletes the tokens. Role grants count
  at once. A token of somebody whose last day has passed is refused.
- **Schaffe is the OAuth server**, and who the person is comes from the normal sign-in (Keycloak or any OIDC provider). So the provider needs no device flow, no
  dynamic registration and no further client, which customers of OSS Deploy could not set up.
- **Command line**: device flow (RFC 8628). `packages/cli/schaffe.mjs` is one file without dependencies, published by hand as `@ossdeploy/schaffe` (`npm publish` in `packages/cli`).
- **AI assistants**: `/mcp` answers 401 with the address of its metadata (RFC 9728), the client registers itself (RFC 7591) and uses the authorization code flow with PKCE.
  A registration is not stored: the client ID contains it, signed with `SESSION_SECRET`. Redirects only to https, the same computer or known desktop apps (`APP_SCHEMES`).
  No refresh tokens: after 90 days the assistant asks again.
- **Waiting requests** (`app_private.auth_requests`) live 10 minutes, an authorization code one minute, and each can be used once.

## 24. View as another person

Migration `20261230000004_impersonation.ts`; backend `routes/impersonation.ts`, `lib/sessions.ts`, `lib/auth.ts`; SPA button "View as" on `/people/$personId` and `ImpersonationBanner`.

- **Who:** HR, from a browser session, for anybody who still works here. No access tokens, no MCP. It ends after 30 minutes, with "Stop", at sign-out, or as soon as the HR rights are gone.
- **What is shown:** the session keeps its owner; the request runs as the person with the role `schaffe_employee`, also when the person is HR or admin, so nobody gains rights.
- **Read only:** `requirePrincipal` refuses every method but GET, HEAD and OPTIONS. That includes calls of functions through POST.
- **Kept private:** the JWT claim `act` names the real user. `schaffe.is_impersonated()` reads it, and restrictive policies hide private notes, private OKRs and their entries in the change log.
  `api.growth_talks` leaves out preparation that is not shared yet.
- **Log:** `schaffe.impersonations` has one row per view, with who, whom, start and end; its changes are in the change log for HR and the person.

## 25. Languages

English and German, frontend only: `lib/i18n.ts` with `tr()` and `trParts()`, the German texts in `lib/i18n.de.ts`.

- **The English text is the key.** A text without a translation appears in English; `scripts/i18n.test.mjs` fails for it, and for a translation that loses a placeholder.
- **The language is read once** from `localStorage` (`schaffe.lang`), else from the browser. Switching reloads the page, so labels in module constants are translated too.
- **Not translated:** content from the database, among it the templates of growth talks, messages of the backend and database, the release notes, the MCP server and the command line.
- Dates stay `YYYY-MM-DD` in both languages. German uses "du".
