/**
 * Integration tests against the live mock stack (PostgREST on POSTGREST_URL, seeded with `pnpm mock:db`).
 * Run with `pnpm --filter @schaffe/mcp test` (loads ../credentials/packages/mcp/.env.local).
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMcpHttpHandler } from '../src/http.js';
import { signPostgrestJwt } from '../src/jwt.js';
import { TOOL_NAMES } from '../src/server.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const VERBOSE = process.env.MCP_TEST_VERBOSE === '1';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<Json> {
  const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
  const text = res.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
  if (res.isError) throw new Error(`${name} failed: ${text}`);
  expect(res.structuredContent).toBeDefined();
  expect(JSON.parse(text)).toEqual(res.structuredContent);
  if (VERBOSE) console.log(`\n### ${name} ${JSON.stringify(args)}\n${text.slice(0, 1500)}${text.length > 1500 ? ' …' : ''}`);
  return res.structuredContent;
}

describe('stdio server (pnpm mcp:stdio)', () => {
  const client = new Client({ name: 'schaffe-mcp-test', version: '0.0.0' });

  beforeAll(async () => {
    const transport = new StdioClientTransport({
      command: 'pnpm',
      args: ['-s', '-C', repoRoot, 'mcp:stdio'],
      env: process.env as Record<string, string>,
      stderr: 'pipe',
    });
    await client.connect(transport);
  });
  afterAll(async () => {
    await client.close();
  });

  it('lists all tools with input + output schemas and read-only annotations', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...TOOL_NAMES].sort());
    for (const t of tools) {
      expect(t.description?.length).toBeGreaterThan(80);
      expect(t.outputSchema).toBeDefined();
      expect(t.annotations?.readOnlyHint).toBe(true);
    }
  });

  it('search "müller" finds people', async () => {
    const { results } = await call(client, 'search', { q: 'müller', limit: 5 });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].kind).toBe('person');
    expect(results[0].title).toMatch(/Müller/);
  });

  it('search kind=org_unit', async () => {
    const { results } = await call(client, 'search', { q: 'robot safety guild', kind: 'org_unit', limit: 3 });
    expect(results[0].title).toBe('Robot Safety Guild');
    expect(results.every((r: Json) => r.kind === 'org_unit')).toBe(true);
  });

  it('get_person by e-mail: memberships, dotted line, attributes', async () => {
    const p = await call(client, 'get_person', { email: 'employee@blackforest-sensors.example' });
    expect(p.person.display_name).toBe('Mia Schulz');
    expect(p.person.primary_org_unit_code).toBe('ENG-SW');
    expect(p.memberships.map((m: Json) => m.org_unit_name)).toContain('Robot Safety Guild');
    expect(p.memberships.some((m: Json) => m.org_unit_kind === 'project')).toBe(true);
    expect(p.managers.some((m: Json) => m.line_type === 'solid' && m.manager_name === 'Jonas Becker')).toBe(true);
    expect(p.managers.some((m: Json) => m.line_type === 'dotted')).toBe(true);
    expect(p.attributes.length).toBeGreaterThan(0);
  });

  it('get_person for the manager has direct reports', async () => {
    const p = await call(client, 'get_person', { email: 'manager@blackforest-sensors.example' });
    expect(p.direct_reports.map((r: Json) => r.person_name)).toContain('Mia Schulz');
    expect(p.person.direct_report_count).toBeGreaterThan(0);
  });

  it('get_person with unknown e-mail is a tool error', async () => {
    const res = (await client.callTool({ name: 'get_person', arguments: { email: 'nobody@nowhere.example' } })) as CallToolResult;
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.content)).toMatch(/No person with e-mail/);
  });

  it('list_people with filters returns a total', async () => {
    const all = await call(client, 'list_people', { limit: 5 });
    expect(all.total).toBeGreaterThan(100);
    expect(all.people).toHaveLength(5);

    const contractors = await call(client, 'list_people', { worker_type: 'contractor', status: ['active', 'leaving'], limit: 3 });
    expect(contractors.total).toBeGreaterThan(3);
    expect(contractors.people.every((p: Json) => p.worker_type === 'contractor')).toBe(true);

    const eng = await call(client, 'list_people', { org_unit_code: 'ENG', limit: 1 });
    const engDirect = await call(client, 'list_people', { org_unit_code: 'ENG', include_descendants: false, limit: 1 });
    expect(eng.total).toBeGreaterThan(engDirect.total);

    const berlin = await call(client, 'list_people', { location: 'berlin', q: 'engineer', limit: 3 });
    expect(berlin.people.every((p: Json) => p.location === 'Freiburg')).toBe(true);

    const d = new Date();
    const in90 = new Date(d.getTime() + 90 * 86400_000).toISOString().slice(0, 10);
    // the service role sees who left, not who is going to leave
    const today = d.toISOString().slice(0, 10);
    expect((await call(client, 'list_people', { leaving_between: { from: today, to: in90 }, limit: 3 })).total).toBe(0);
    expect((await call(client, 'list_people', { leaving_between: { from: '2020-01-01', to: today }, sort: 'end_date', limit: 3 })).total).toBeGreaterThan(0);
    const starting = await call(client, 'list_people', { starting_between: { from: d.toISOString().slice(0, 10) }, limit: 3 });
    expect(starting.people.every((p: Json) => p.status === 'preboarding')).toBe(true);
  });

  it('list_org_units by kind and q', async () => {
    const divisions = await call(client, 'list_org_units', { kind: 'division' });
    expect(divisions.total).toBe(5);
    const guilds = await call(client, 'list_org_units', { q: 'guild' });
    expect(guilds.org_units.map((u: Json) => u.name)).toContain('Robot Safety Guild');
  });

  it('get_org_unit BFS has 5 children', async () => {
    const u = await call(client, 'get_org_unit', { code: 'BFS', member_limit: 5 });
    expect(u.org_unit.kind).toBe('company');
    expect(u.children).toHaveLength(5);
    expect(u.parents).toHaveLength(0);
    expect(u.org_unit.total_headcount).toBeGreaterThan(80);
  });

  it('get_org_unit of a guild shows secondary parents and members', async () => {
    const { results } = await call(client, 'search', { q: 'Robot Safety Guild', kind: 'org_unit', limit: 1 });
    const u = await call(client, 'get_org_unit', { org_unit_id: results[0].id });
    expect(u.parents.some((p: Json) => p.edge_type === 'secondary')).toBe(true);
    expect(u.members.map((m: Json) => m.person_name)).toContain('Mia Schulz');
  });

  it('get_org_unit_tree descendants + ancestors', async () => {
    const tree = await call(client, 'get_org_unit_tree', { code: 'BFS' });
    expect(tree.nodes.length).toBeGreaterThan(12);
    expect(tree.nodes[0]).toMatchObject({ code: 'BFS', depth: 0 });
    expect(tree.edges.some((e: Json) => e.edge_type === 'secondary')).toBe(true);
    const shallow = await call(client, 'get_org_unit_tree', { code: 'BFS', max_depth: 1 });
    expect(shallow.nodes).toHaveLength(6);
    const up = await call(client, 'get_org_unit_tree', { code: 'ENG-SW', direction: 'ancestors' });
    expect(up.nodes.at(-1).code).toBe('BFS');
  });

  it('get_management_chain reaches the CEO', async () => {
    const c = await call(client, 'get_management_chain', { email: 'employee@blackforest-sensors.example' });
    expect(c.chain[0].display_name).toBe('Mia Schulz');
    expect(c.chain[1].display_name).toBe('Jonas Becker');
    expect(c.chain.at(-1).display_name).toBe('Katharina Brandt');
    expect(c.levels_to_top).toBe(c.chain.length - 1);
  });

  it('list_changes for the demo employee + by table/time', async () => {
    const ch = await call(client, 'list_changes', { email: 'employee@blackforest-sensors.example', limit: 20 });
    expect(ch.total).toBeGreaterThan(0);
    expect(ch.changes.length).toBeGreaterThan(0);
    const upd = await call(client, 'list_changes', { table: 'people', operation: 'UPDATE', since: '2025-01-01', limit: 3 });
    expect(upd.changes.every((c: Json) => c.changes && Object.keys(c.changes).length > 0)).toBe(true);
    const byActor = await call(client, 'list_changes', { actor: 'hr.admin@blackforest-sensors.example', until: '2026-12-31', limit: 1 });
    expect(byActor.total).toBeGreaterThan(50);
  });

  it('headcount_timeline company + unit', async () => {
    const all = await call(client, 'headcount_timeline', { months: 6 });
    expect(all.points).toHaveLength(6);
    expect(all.org_unit).toBeNull();
    const eng = await call(client, 'headcount_timeline', { months: 3, code: 'ENG' });
    expect(eng.org_unit.code).toBe('ENG');
    expect(eng.points.at(-1).headcount).toBeLessThan(all.points.at(-1).headcount);
  });
  it('list_growth_talks for the demo employee (metadata only)', async () => {
    const all = await call(client, 'list_growth_talks', { person_email: 'employee@blackforest-sensors.example', limit: 50 });
    expect(all.total).toBeGreaterThanOrEqual(7);
    expect(all.talks.every((t: Json) => t.person_name === 'Mia Schulz')).toBe(true);
    expect(all.talks[0]).not.toHaveProperty('shared_notes');
    const completed = await call(client, 'list_growth_talks', { person_email: 'employee@blackforest-sensors.example', status: 'completed' });
    expect(completed.total).toBeGreaterThanOrEqual(6);
    const now = new Date();
    const upcoming = await call(client, 'list_growth_talks', {
      person_email: 'employee@blackforest-sensors.example',
      status: 'scheduled',
      from: now.toISOString(),
      to: new Date(now.getTime() + 10 * 86400_000).toISOString().slice(0, 10),
      order: 'oldest',
    });
    expect(upcoming.talks[0].host_name).toBe('Jonas Becker');
    const overdue = await call(client, 'list_growth_talks', { host_email: 'manager@blackforest-sensors.example', overdue_only: true });
    expect(overdue.total).toBeGreaterThan(0);
    expect(overdue.talks.every((t: Json) => t.is_overdue && t.status === 'scheduled')).toBe(true);
  });

  it('directory_as_of: people of a division at an instant', async () => {
    const res = await call(client, 'directory_as_of', { as_of: '2026-01-15T12:00:00Z', unit_code: 'ENG', limit: 5 });
    expect(res.total).toBeGreaterThan(5);
    expect(res.rows).toHaveLength(5);
    expect(res.rows.every((r: Json) => r.division_code === 'ENG')).toBe(true);
  });

  it('list_positions as the service role: open positions only, filtered by unit subtree', async () => {
    const all = await call(client, 'list_positions');
    expect(all.total).toBeGreaterThan(0);
    const web = await call(client, 'list_positions', { unit_code: 'ENG', status: ['open', 'draft'] });
    expect(web.positions.some((p: Json) => p.org_unit_code === 'ENG-SW')).toBe(true);
    expect(web.positions.every((p: Json) => p.status === 'open')).toBe(true); // drafts are hidden
    expect(web.total).toBeLessThan(all.total);
    const one = await call(client, 'list_positions', { position_id: web.positions[0].id });
    expect(one.positions).toEqual([web.positions[0]]);
  });

  it('list_okrs / get_okr as the service role: public okrs only, alignment up to the company', async () => {
    const company = await call(client, 'list_okrs', { unit_code: 'BFS' });
    expect(company.total).toBeGreaterThanOrEqual(3);
    expect(company.okrs.every((g: Json) => g.period === 'year' && g.visibility === 'public')).toBe(true);
    expect(company.okrs.every((g: Json) => /^\d{4}-BFS-\d+$/.test(g.key))).toBe(true);
    const mine = await call(client, 'list_okrs', { owner_email: 'employee@blackforest-sensors.example' });
    expect(mine.okrs.map((g: Json) => g.visibility)).toEqual(['public']); // shared + private are hidden from the service
    const g = await call(client, 'get_okr', { okr_id: mine.okrs[0].id });
    expect(g.okr.my_access).toBe('public');
    expect(g.key_results.length).toBeGreaterThan(0);
    expect(g.key_results.every((k: Json) => k.progress >= 0 && k.progress <= 1)).toBe(true);
    expect(g.parent?.owner_kind).toBe('org_unit');
    const team = await call(client, 'get_okr', { okr_id: g.parent.id });
    expect(team.children.some((c: Json) => c.id === g.okr.id)).toBe(true);
  });

  it('get_growth_talk as the service role returns metadata + action items but no content', async () => {
    const { talks } = await call(client, 'list_growth_talks', {
      person_email: 'employee@blackforest-sensors.example',
      status: 'completed',
      limit: 1,
    });
    const t = await call(client, 'get_growth_talk', { talk_id: talks[0].id });
    expect(t.talk.id).toBe(talks[0].id);
    expect(t.talk.status).toBe('completed');
    expect(t.content_visible).toBe(false);
    expect(t.content).toBeNull();
    expect(t.content_note).toMatch(/not visible/);
    expect(t.action_items.length).toBeGreaterThan(0);
    expect(t.action_items.every((i: Json) => !('details' in i))).toBe(true);
    const text = JSON.stringify(t);
    for (const field of ['person_prep', 'host_prep', 'shared_notes', 'summary']) expect(text).not.toContain(`"${field}"`);
  });

  it('growth_talk_coverage: ~85 % with series, some overdue', async () => {
    const c = await call(client, 'growth_talk_coverage', { limit: 10 });
    expect(c.summary.people).toBeGreaterThan(50);
    expect(c.summary.coverage_percent).toBeGreaterThan(75);
    expect(c.summary.coverage_percent).toBeLessThan(95);
    expect(c.summary.overdue).toBeGreaterThan(0);
    expect(c.summary.with_series + c.summary.without_series).toBe(c.summary.people);
    expect(c.rows).toHaveLength(10);
    expect(c.rows[0].is_overdue).toBe(true);
    const overdue = await call(client, 'growth_talk_coverage', { overdue_only: true, limit: 500 });
    expect(overdue.matching).toBe(c.summary.overdue);
    expect(overdue.rows.every((r: Json) => r.is_overdue)).toBe(true);
    const none = await call(client, 'growth_talk_coverage', { has_series: false, limit: 5 });
    expect(none.matching).toBe(c.summary.without_series);
    const eng = await call(client, 'growth_talk_coverage', { code: 'ENG', limit: 0 });
    expect(eng.org_unit.code).toBe('ENG');
    expect(eng.rows).toHaveLength(0);
    expect(eng.summary.people).toBeLessThan(c.summary.people);
  });

  it('growth_talk_stats: monthly counts', async () => {
    const s = await call(client, 'growth_talk_stats', { months: 6 });
    expect(s.points.length).toBeGreaterThan(0);
    expect(s.points.length).toBeLessThanOrEqual(6);
    expect(s.totals.completed).toBeGreaterThan(20);
    expect(s.totals.completion_rate_percent).toBeGreaterThan(50);
  });

  it('list_action_items: open items of the demo employee, carried-over copies once', async () => {
    const latest = await call(client, 'list_action_items', { person_email: 'employee@blackforest-sensors.example', status: 'open' });
    const all = await call(client, 'list_action_items', {
      person_email: 'employee@blackforest-sensors.example',
      status: 'open',
      latest_only: false,
    });
    expect(latest.total).toBeGreaterThan(0);
    expect(all.total).toBeGreaterThanOrEqual(latest.total);
    expect(latest.action_items.every((i: Json) => i.status === 'open' && !('details' in i))).toBe(true);
    const owned = await call(client, 'list_action_items', { owner_email: 'manager@blackforest-sensors.example', limit: 5 });
    expect(owned.action_items.every((i: Json) => i.owner_name === 'Jonas Becker')).toBe(true);
  });
});

describe('streamable HTTP handler (stateless, per-request token)', () => {
  const secret = process.env.PGRST_JWT_SECRET;
  const postgrestUrl = process.env.POSTGREST_URL;
  let httpServer: http.Server;
  let url: URL;
  const seenTokens: string[] = [];
  let employeeId = '';

  async function serviceGet<T>(path: string): Promise<T> {
    const token = signPostgrestJwt(secret as string, { role: 'schaffe_service', sub: 'service:mcp-test' }).token;
    const res = await fetch(`${postgrestUrl}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    expect(res.ok).toBe(true);
    return (await res.json()) as T;
  }

  beforeAll(async () => {
    if (!secret || !postgrestUrl) throw new Error('POSTGREST_URL / PGRST_JWT_SECRET missing — run via `pnpm test`');
    const [employee] = await serviceGet<Array<{ id: string }>>('/people?email=eq.employee@blackforest-sensors.example&select=id');
    if (!employee) throw new Error('demo user employee@blackforest-sensors.example missing — run `pnpm mock:db`');
    employeeId = employee.id;
    const handler = createMcpHttpHandler({ postgrestUrl });
    httpServer = http.createServer((req, res) => {
      // Simulates the backend: auth → token, body parsed beforehand (like Fastify), then the handler.
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const auth = req.headers.authorization ?? '';
        const token =
          auth === 'Bearer test-user'
            ? signPostgrestJwt(secret, { role: 'schaffe_employee', sub: 'test' }).token
            : auth === 'Bearer employee'
              ? signPostgrestJwt(secret, { role: 'schaffe_employee', sub: employeeId, email: 'employee@blackforest-sensors.example' }).token
              : 'invalid';
        seenTokens.push(auth);
        const raw = Buffer.concat(chunks).toString('utf8');
        void handler(req, res, raw ? JSON.parse(raw) : undefined, token);
      });
    });
    await new Promise<void>((r) => httpServer.listen(0, '127.0.0.1', r));
    url = new URL(`http://127.0.0.1:${(httpServer.address() as AddressInfo).port}/mcp`);
  });
  afterAll(async () => {
    await new Promise((r) => httpServer.close(r));
  });

  it('serves tools with the per-request user token', async () => {
    const client = new Client({ name: 'schaffe-mcp-http-test', version: '0.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: 'Bearer test-user' } } }),
    );
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(TOOL_NAMES.length);
    const u = await call(client, 'get_org_unit', { code: 'BFS', member_limit: 0 });
    expect(u.children).toHaveLength(5);
    const s = await call(client, 'search', { q: 'müller', limit: 3 });
    expect(s.results.length).toBeGreaterThan(0);
    await client.close();
    expect(seenTokens.length).toBeGreaterThan(2);
  });

  it('get_growth_talk with the employee token returns the content of her own talk', async () => {
    const client = new Client({ name: 'schaffe-mcp-http-test', version: '0.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: 'Bearer employee' } } }),
    );
    const { talks } = await call(client, 'list_growth_talks', { person_id: employeeId, status: 'completed', limit: 1 });
    expect(talks).toHaveLength(1);
    const t = await call(client, 'get_growth_talk', { talk_id: talks[0].id });
    expect(t.content_visible).toBe(true);
    expect(t.content.my_relation).toBe('person');
    expect(t.content.summary).toBeTruthy();
    expect(t.content.sections.length).toBeGreaterThan(0);
    expect(t.content.sections.some((sec: Json) => sec.shared_notes)).toBe(true);
    expect(t.action_items.every((i: Json) => 'details' in i)).toBe(true);
    expect(JSON.stringify(t)).not.toMatch(/private/i);

    // a talk she is not related to is invisible (no content, no metadata)
    const [other] = await serviceGet<Array<{ id: string }>>(
      `/growth_talks_meta?person_id=neq.${employeeId}&host_id=neq.${employeeId}&select=id&limit=1`,
    );
    expect(other).toBeDefined();
    const res = (await client.callTool({ name: 'get_growth_talk', arguments: { talk_id: other?.id } })) as CallToolResult;
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.content)).toMatch(/No growth talk/);
    await client.close();
  });

  it('list_okrs with the employee token includes her shared and private okrs', async () => {
    const client = new Client({ name: 'schaffe-mcp-http-test', version: '0.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: 'Bearer employee' } } }),
    );
    const { okrs: okrs } = await call(client, 'list_okrs', { owner_person_id: employeeId });
    expect(okrs.map((g: Json) => g.visibility).sort()).toEqual(['private', 'public', 'shared']);
    const priv = await call(client, 'get_okr', { okr_id: okrs.find((g: Json) => g.visibility === 'private').id });
    expect(priv.okr.my_access).toBe('owner');
    expect(priv.okr.can_edit).toBeUndefined();
    await client.close();
  });

  it('an invalid token surfaces as a readable tool error', async () => {
    const client = new Client({ name: 'schaffe-mcp-http-test', version: '0.0.0' });
    await client.connect(new StreamableHTTPClientTransport(url));
    const res = (await client.callTool({ name: 'search', arguments: { q: 'x' } })) as CallToolResult;
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.content)).toMatch(/PostgREST 401/);
    await client.close();
  });

  it('GET is rejected with 405', async () => {
    const res = await fetch(url, { headers: { Accept: 'text/event-stream' } });
    expect(res.status).toBe(405);
  });
});
