# @schaffe/frontend

Schaffe web app — Vite 7 + React 19 + TypeScript (strict) + TanStack Query/Router + Ant Design 6 + echarts.
Spec: `docs/00_implementation_plan.md` §9 (backend contract §7, data contract §5).

```bash
pnpm --filter @schaffe/frontend dev         # http://localhost:6744, proxies /api + /mcp → http://127.0.0.1:6743
pnpm --filter @schaffe/frontend typecheck
pnpm --filter @schaffe/frontend lint
pnpm --filter @schaffe/frontend build       # → dist/
pnpm screenshots                             # Playwright → docs/screenshots/, on a demo company of its own (ONLY=people,goals)
```

## Dev without the backend: `SCHAFFE_DEV_DIRECT=1`

When the BFF (`packages/backend`, port 6743) is not running, the SPA can talk to PostgREST directly:

```bash
pnpm mock:db                                              # once: postgres + postgrest + mock data
pnpm with-mock pnpm --filter @schaffe/frontend dev:direct # = SCHAFFE_DEV_DIRECT=1 vite, http://localhost:6755
```

What it does (dev server only, `dev/direct.ts`, never in a build):

- at startup runs `pnpm -s local:jwt schaffe_hr` in the repo root (child_process) and keeps the token in memory
  (8 h lifetime — restart the dev server after that);
- proxies `/api/rest/*` → `http://127.0.0.1:6742/*` (override with `SCHAFFE_POSTGREST_URL`) with
  `Authorization: Bearer <token>`;
- stubs `GET /api/auth/config` (mock mode, all demo users listed), `GET /api/me` (the `hr.admin@` demo user from the token),
  `POST /api/auth/mock-login`, `POST /api/auth/logout` and `GET /api/health`. The stub keeps one in-memory session for all
  browsers: it starts signed in, logout makes `/api/me` return 401, any demo-user card signs in again (always as hr.admin).

`SCHAFFE_BACKEND_URL` overrides the normal proxy target (default `http://127.0.0.1:6743`).

## Structure

```
index.html                  theme bootstrap (no flash), mounts src/main.tsx
vite.config.ts              port 6744 (SCHAFFE_FRONTEND_PORT), proxy, dev-direct switch, manual chunks (antd / echarts)
dev/direct.ts               SCHAFFE_DEV_DIRECT=1 proxy + auth stubs
scripts/screenshots.mjs     list of the pictures and how they are taken; started by scripts/screenshots.sh in the repo root
src/
  main.tsx                  QueryProvider → ThemeProvider → ErrorBoundary → RouterProvider
  router.tsx                code-based TanStack Router (like the ossdeploy_com reference)
  app/                      pages, one folder per route (`[param]` = path param)
    login/page.tsx
    people/page.tsx, people/[personId]/page.tsx
    org-units/page.tsx, org-units/[orgUnitId]/page.tsx
    growth-talks/page.tsx (+ MyTalksTab, TeamTab, OrgTab), growth-talks/[talkId]/page.tsx
    changes/page.tsx
    okrs/page.tsx, okrs/[okrId]/page.tsx
    goals/page.tsx (goals tied to the bonus = `bonus_goals` in the API)
    Page404.tsx, globals.css
  api/                      all HTTP + TanStack Query hooks
    client.ts               apiFetch (X-Requested-With, 401 → /login?returnTo), rest<T>(), restAll(), restCount()
    keys.ts                 query keys per resource
    auth.ts people.ts orgUnits.ts memberships.ts reporting.ts attributes.ts changeLog.ts headcount.ts search.ts growth.ts
  components/
    layout/                 Shell (sider + drawer on mobile), Sidebar, Header, UserMenu, Logo, nav
    providers/              ThemeProvider (antd tokens light/dark, persisted), QueryProvider
    auth/RequireAuth.tsx    guard for every route except /login
    search/CommandPalette   Ctrl/⌘+K palette
    charts/                 EChart (wrapper), HeadcountChart, LayeredGraph (DAG renderer), GrowthStatsChart,
                            CoverageByDivisionChart
    growth/                 SectionField (autosave cell), ActionItems, PrivateNotes, SeriesDialog,
                            RescheduleDialog, CompleteTalkModal, GrowthProfileCard, PersonSelect, GrowthTags
    org/OrgGraph.tsx        org unit DAG + legend/kind toggles
    history/ChangeHistory   change_log → human-readable timeline
    people/PeopleFilters    filter bar (URL-synced)
    people/PeopleMap        people per country (follows the filters)
  assets/world.json         country outlines: Natural Earth 10m (public domain), simplified to 0.04°; `name` = ISO code,
                            `box` = [west, south, east, north] without remote territories
    ui/                     avatar, tags, links, page header, KPI tile, empty/error/skeleton states, ErrorBoundary
  lib/i18n.ts, i18n.de.ts    tr() and trParts(): English text = key, German texts
  lib/
    dag-layout.ts           Sugiyama-style layered layout (see below)
    format.ts colors.ts csv.ts org-tree.ts search-params.ts useDebounced.ts
```

Row types come from `@schaffe/shared` (never redefined here).

## PostgREST helper

```ts
const { data, total } = await rest<Person[]>('people', {
  params: { select: 'id,display_name', status: 'eq.active', order: 'display_name.asc', limit: 25, offset: 0 },
  count: true, // Prefer: count=exact → total from Content-Range
});
const all = await restAll<OrgUnit>('org_units');      // pages by 1000 (PostgREST max rows)
const n = await restCount('people', { status: 'eq.leaving' });
```

Filter values with user input go through `pgQuote()` / `inList()`.

## Routes

Sorting, page and column filters of tables are in the URL too (`sort=key` / `sort=-key`, `page=2`; `components/ui/UrlTable.tsx`). Rule: [AGENTS.md](../../AGENTS.md).

| route | content |
|---|---|
| `/login` | demo-user cards (mock); oidc: straight to the identity provider, or "Sign in with {displayName}" after a logout or an error; `?returnTo=` preserved, `?error=` shown |
| `/` | → `/people` |
| `/people` | KPI tiles (click = filter), headcount chart (12/24/36 months), filters in the URL (`q,status,type,unit,sub,loc,sort,desc,page,size`), server-side paginated/sorted table, CSV export of the current filter; HR: New person |
| `/locations` | map (zoomed to the country, or the continent if there are several: `lib/map-extent.ts`) and list of the places people work at, with address, legal entity and tags (filter: `tags=a,b`); HR adds, edits and deletes them; people keep a deleted one by name |
| `/job-titles` | `?q=`; one card per job: what it entails (Markdown) and its career levels with the number of people (`lib/career-ladder.ts`); HR edits texts and the career levels |
| `/people/$personId` | header + tabs (`?tab=`): Organisation (default: chain breadcrumb, dotted managers, neighbourhood graph if there is more than a solid manager, reports, memberships current/past), Job (job description in Markdown, edited by HR, else the one of the job title; postings the person was hired with), Timeline (start, parental leave, capacity, unit and manager changes, leaving and retirement date, as a chart and a table), Growth & OKRs (next/last growth talk, current OKRs), Employment (details + attributes, current + history), History (change history) |
| `/org-units` | `?tab=` graph (default) / `list` / `tree`; `?hide=chapter,guild` hides kinds; `?q=` highlights/filters; HR: add and remove units with an effective date, `?on=YYYY-MM-DD` shows a past day (Ctrl+K) |
| `/org-units/$orgUnitId` | header, purpose (HR edits), tabs (`?tab=`): overview (default: parents and all descendants as a graph), `people` (direct or whole subtree), `statistics` (headcount chart, map), `history` |
| `/okrs` | OKRs: `?period=` `2026` / `2026-Q4` / `2026-12` (default: current quarter), `unit` (default: the company; shows the unit and those directly below, aligned OKRs to drill down), `owner=me\|below`; New OKR dialog |
| `/okrs/$okrId` | OKR: key, confidence, key results (inline check-ins), aligned OKRs, shares, history; edit / delete / add aligned OKR for editors. `/goals/<id>` redirects here |
| `/goals` | goals tied to the bonus: `?period=` (default: the current one of the existing periods; managers create periods), `scope=team` (managers) / `all` (HR); people start collapsed (Expand all), own goals open; status with the talk of the period, acknowledge all goals of a period, reports without goals are listed, + in a row adds a goal for one or several reports, give a goal to others (managers); `meeting=<person id>`: only this report's goals, no navigation, no names of others, to share the screen, achievement range (HR) |
| `/positions` | open positions: `?status=all` (drafts and closed ones the caller may see), `unit` (incl. sub-units), `q`; New position (HR, unit leads) |
| `/careers`, `/careers/$jobId` | public, no sign-in: open positions that are announced externally (switched on in the settings) |
| `/positions/$positionId` | position: description, details, history; edit / delete if `can_edit` |
| `/trainings` | `?tab=` my (default) / `compliance` (line managers: everybody below them; HR: all): `unit` (incl. sub-units), `training`, `status`, `q`, `weeks=52`; CSV / `courses` (HR): upload, assign |
| `/trainings/$trainingId` | runs the SCORM course in an iframe from its own host |
| `/admin/point-in-time` | HR: who worked where at `?at=YYYY-MM-DDTHH:mm:ssZ` (UTC), `q`; CSV export |
| `/admin/settings` | HR: switches growth talks, OKRs, goals, trainings, open positions and job titles on and off (`useFeatures`); `?tab=retention`: retention periods and erasure |
| `/admin/changes` | global change log, newest first; `?area=` `people` / `org` / `growth` / `okrs` / `goals` / `positions` / `trainings` (default: all directory tables) |
| `/deadlines` (old address: `/timeline`) | the company deadlines HR has set for the level of the person who is signed in, one line per calendar year (`year=2025`, default the current one), one chart for what one does as an employee and one as a manager (`lib/my-deadlines.ts`). No personal talks or trainings. HR: "Edit deadlines" (rules and warnings: `lib/deadlines.ts`). Pointing at a deadline or clicking it shows its time frame on the line. `DeadlineTable.tsx`: all of them with start and due date (`sort`, `page`); HR adds, edits and deletes those with a title of their own |
| `/access-tokens` | own access tokens: create, list, revoke; how to connect the command line and AI assistants |
| `/connect` | `?code=`: allow or deny a program that asks for access; without a code, a field to type it |
| `/growth-talks` | `?tab=` `my` (default; the next thing to do, `history=1` past talks; hidden for people with a team and no talks of their own) / `team` (only if `growth_talk_coverage` returns rows with a `depth`) / `org` (HR only); team: `scope=all`, `f=overdue\|soon\|none`, `q`; org: `unit`, `months=24` |
| `/growth-talks/$talkId` | talk workspace: header (person, host, prev/next in series, Complete, reschedule/cancel/series), agenda (per template section: what was written, and the box the viewer is expected to fill in; other fields open on request), action items; private notes and the series are collapsed |

## Growth talks (UI notes)

- **Editability** is derived from `my_relation` (`lib/growth.ts`, mirrors the DB column check): person → own prep, shared
  notes, ack; host → host prep, shared notes, Complete; manager / HR → scheduling only (banner).
  Content cells are editable while the talk is `scheduled`; afterwards they are the record (read-only).
- **Autosave** (`components/growth/SectionField.tsx`): each cell saves through `rpc/set_growth_talk_section` (one section
  key at a time, so the other party's text is never overwritten), debounced 900 ms, on blur, Ctrl+S, and on unmount.
  The response map is merged into the cached talk. The talk refetches every 30 s; a cell adopts server text only while it
  is neither focused nor dirty. Pending saves block `beforeunload`; the header shows "Saving… / All changes saved".
- Hidden prep (`null` from the view) renders as a hatched cell "Visible to you from <prep_shared_at>"; the author's own
  cells show "only you until <date>".
- Carried-over action items: per talk they appear once (with a "Carried over · <date>" tag linking to the source talk);
  in "My open action items" chains are de-duplicated (`dedupeCarried`).
- Series POST/PATCH responses carry a stale `next_talk_id` → the series is re-read after every write.
- Sidebar badge: my scheduled talks (person or host) with `scheduled_at` ≤ now + 7 days (includes overdue).
- Ctrl+K: "Go to growth talks"; on a person result, Shift+Enter (or the inline button) opens their next / latest talk.
- The profile change history filters out `growth_*` tables (HR sees those rows via `subject_person_id`).

## DAG layout (`src/lib/dag-layout.ts`)

1. **Layering** — longest path from the sources over primary edges; secondary edges also push their target below
   the source (`secondaryConstrains`, default on) so every edge points forward. Optional `minLayer` per node.
2. **Normalisation** — primary edges spanning > 1 layer get dummy nodes (drawn as polylines through invisible nodes).
3. **Ordering** — DFS over the primary tree (crossing-free for primary edges), then alternating down/up barycenter
   sweeps (secondary edges weighted 0.25); the ordering with the fewest weighted crossings wins. Nodes reachable only
   via secondary edges are "adopted" by their closest secondary parent so they sit next to it.
4. **Coordinates** — per layer, weighted isotonic regression (pool-adjacent-violators) places nodes as close as possible
   to their parent (down pass) / the centre of their children (up pass) subject to `radius + gap` separation;
   nodes without neighbours in the sweep direction float. Ends with an up pass → parents centred over children.

`LayeredGraph` renders it left-to-right as an echarts `graph` series with `layout: 'none'`, a view box equal to the
layout's bounding box (1:1 scale, so labels never overlap), roam zoom/pan, hover adjacency focus, solid primary
edges and dashed curved secondary edges.
