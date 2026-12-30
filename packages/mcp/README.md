# @schaffe/mcp

MCP server for Schaffe (read-only HR directory tools). Every tool call goes through PostgREST
(API first, never SQL), so the model sees exactly what the JWT's role may read.
Spec: `docs/00_implementation_plan.md` §8.

## Tools

| tool | what it does |
| --- | --- |
| `search` | fuzzy search over people (name, e-mail, employee no., title) and org units (name, code); `kind` filter |
| `list_people` | filters `q`, `status`, `worker_type`, `org_unit_id`/`org_unit_code` (+ `include_descendants`, `primary_only`), `location`, `manager_id`, `starting_between`, `leaving_between`; `sort`, `limit`/`offset`; returns `total` |
| `get_person` | by `person_id`, `email` or `employee_number`: profile, memberships, `managers` (solid + dotted), `direct_reports`, `dotted_reports`, attributes; `include_history` |
| `list_org_units` | filters `kind`, `q`; counts, headcount, lead |
| `get_org_unit` | by `org_unit_id` or `code`: unit, parents (with `edge_type`), children, current members (leads first), headcount |
| `get_org_unit_tree` | descendants (default) or ancestors of a unit, DAG nodes + edges (by code), `max_depth` |
| `get_management_chain` | solid chain upwards to the CEO (depth 0 = the person) |
| `list_changes` | change log filtered by subject person/unit, `table`, `row_id`, `operation`, `actor`, `since`/`until` |
| `headcount_timeline` | monthly headcount / joiners / leavers / employees / contractors, company-wide or per unit subtree |
| `directory_as_of` | `api.directory_as_of(as_of)`: who worked in which unit / department / division, for whom, at an instant, as recorded then; `person_id`, `unit_code`, `q`, `limit`/`offset`; returns `total`. HR and service role only |
| `list_growth_talks` | growth talk **metadata** (`api.growth_talks_meta`): `person_id`/`person_email`, `host_id`/`host_email`, `status`, `from`/`to` (scheduled_at), `overdue_only`, `order`, `limit`/`offset`; returns `total` |
| `get_growth_talk` | one talk by `talk_id`: metadata + action items; content (per template section person prep / host prep / shared notes, summary, item details) only if the token may read `api.growth_talks` — else `content: null`, `content_visible: false` and a note |
| `growth_talk_coverage` | `api.growth_talk_coverage` by `org_unit_id`/`code`: summary over the scope (people, with/without series, coverage %, overdue, never completed) + rows filtered by `overdue_only` / `has_series`, capped by `limit`/`offset` (overdue first) |
| `growth_talk_stats` | `api.growth_talk_stats`: monthly completed / cancelled / missed / scheduled, totals and completion rate; `months`, `org_unit_id`/`code` |
| `list_action_items` | growth talk action items (`api.growth_talk_action_items_meta`, no details): `person_id`/`person_email`, `owner_id`/`owner_email`, `status`, `talk_id`, `due_before`, `latest_only` (default: each carried-over item once); returns `total` |
| `list_okrs` | `api.okrs`: OKRs whose period contains `date` (default today) or exactly `period_start`; `period`, `owner_person_id`/`owner_email`, `owner_org_unit_id`/`unit_code`, `parent_id`, `top_level_only`, `status`, `q`; returns `total`. Service role: public goals only |
| `get_okr` | one OKR (`okr_id`) + key results, parent, visible aligned children, `shared_with` |
| `list_positions` | `api.positions`: `status` (default `open`), `position_id`, `org_unit_id`/`unit_code` (+ `include_descendants`), `worker_type`, `location`, `q`, `limit`/`offset`; returns `total`. Service role: open positions only |

All tools are annotated `readOnlyHint`, return compact JSON as text **and** `structuredContent`
(each tool declares an `outputSchema` built from the `@schaffe/shared` row schemas).

**Growth talk privacy.** The tools only ever read the `_meta` views, the templates and the coverage / stats RPCs — all
readable by `schaffe_service` (stdio). `get_growth_talk` additionally *tries* `api.growth_talks` (+ action item
details) and falls back to metadata on 403 (service) or when RLS hides the row; over HTTP with an end-user token
(`schaffe_employee` / `schaffe_hr`) the person, host, their solid manager and HR therefore get the content, everyone
else metadata or nothing. `api.growth_talk_private_notes` is never queried.

## stdio (Claude Code, Claude Desktop, …)

The stdio entry reads `POSTGREST_URL` and `PGRST_JWT_SECRET` from
`../credentials/packages/mcp/.env.local` (created by `pnpm local:credentials:init`), mints a
`schaffe_service` JWT (`sub: service:mcp-stdio`, 1 h, re-minted 2 min before expiry) and serves MCP on stdio.

```sh
# from the repo root (src/)
pnpm -s mcp:stdio

# add to Claude Code (use -s so pnpm does not print its script banner to stdout)
claude mcp add schaffe -- pnpm -s -C /absolute/path/to/schaffe/src mcp:stdio
```

Logs go to stderr only (stdout is the MCP channel).

## Streamable HTTP (mounted by the backend at `ALL /mcp`)

```ts
import { createMcpHttpHandler } from '@schaffe/mcp/http';

export interface McpHttpHandlerOptions {
  postgrestUrl: string;          // e.g. http://localhost:6742
  enableJsonResponse?: boolean;  // default true: plain JSON responses instead of SSE
  fetch?: typeof fetch;          // optional override (tests)
}
export type McpHttpHandler = (
  req: IncomingMessage,
  res: ServerResponse,
  parsedBody: unknown,   // already parsed JSON body (Fastify request.body) or undefined
  token: string,         // PostgREST JWT of the calling user (schaffe_employee / schaffe_hr)
) => Promise<void>;
export function createMcpHttpHandler(opts: McpHttpHandlerOptions): McpHttpHandler;
```

Stateless: a fresh `McpServer` + `StreamableHTTPServerTransport` (no session id) per request, all
PostgREST calls of that request use `token`. Only `POST` is handled; `GET`/`DELETE` answer `405`
(allowed by the spec for servers without standalone SSE streams/sessions — clients handle it).

Fastify example:

```ts
const mcp = createMcpHttpHandler({ postgrestUrl: env.POSTGREST_URL });
app.all('/mcp', async (request, reply) => {
  const token = await mintPostgrestJwtFor(request); // 401 before this point if unauthenticated
  reply.hijack();                                   // the handler writes to reply.raw itself
  await mcp(request.raw, reply.raw, request.body, token);
});
```

Clients connect with `StreamableHTTPClientTransport(new URL('http://localhost:6743/mcp'))` and the
same auth as `/api/rest/*` (session cookie or `Authorization: Bearer …`). Without a token they get a 401 that leads them to the sign-in in the browser
(`docs/00_implementation_plan.md` §23), so `claude mcp add --transport http schaffe http://localhost:6744/mcp` is enough. They must send
`Accept: application/json, text/event-stream` (the SDK client does).

Programmatic use with any transport:

```ts
import { createSchaffeMcpServer } from '@schaffe/mcp';
const server = createSchaffeMcpServer({ postgrestUrl, token: () => jwt }); // token may be async
```

## Scripts

```sh
pnpm --filter @schaffe/mcp build      # tsc → dist (exports "." and "./http")
pnpm --filter @schaffe/mcp typecheck
pnpm --filter @schaffe/mcp lint
pnpm --filter @schaffe/mcp stdio      # needs the env (use root `pnpm -s mcp:stdio`)
pnpm --filter @schaffe/mcp test       # integration tests against the running mock stack (pnpm mock:db)
```

`test` loads `../credentials/packages/mcp/.env.local`, spawns the stdio server via the root
`pnpm -s mcp:stdio` (SDK `Client` + `StdioClientTransport`) and calls every tool against the mock
data; it also runs the HTTP handler in a throwaway `node:http` server with `StreamableHTTPClientTransport`.
Set `MCP_TEST_VERBOSE=1` (and pass `--silent=false`) to print tool outputs.
