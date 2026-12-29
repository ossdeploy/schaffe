import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  auditedTableSchema,
  changeLogEntrySchema,
  changeOperationSchema,
  directoryAsOfRowSchema,
  headcountPointSchema,
  managementChainEntrySchema,
  membershipSchema,
  orgEdgeTypeSchema,
  orgUnitKindSchema,
  orgUnitSchema,
  orgUnitTreeNodeSchema,
  personAttributeSchema,
  personSchema,
  personStatusSchema,
  reportingLineSchema,
  searchResultKindSchema,
  searchResultSchema,
  workerTypeSchema,
} from '@schaffe/shared';
import type {
  ChangeLogEntry,
  DirectoryAsOfRow,
  HeadcountPoint,
  ManagementChainEntry,
  Membership,
  OrgUnit,
  OrgUnitEdge,
  OrgUnitTreeNode,
  Person,
  PersonAttribute,
  ReportingLine,
  SearchResult,
} from '@schaffe/shared';
import { z } from 'zod';
import { PostgrestClient, ilikeAny, op, quote } from './postgrest.js';
import type { Filters, TokenProvider } from './postgrest.js';
import { OKR_TOOL_NAMES, registerOkrTools } from './okrs.js';
import { POSITION_TOOL_NAMES, registerPositionTools } from './positions.js';
import { GROWTH_TOOL_NAMES, registerGrowthTools } from './growth.js';
import { READ_ONLY, asArray, columns, dateRange, nextDay, ok, project, rangeFilters, today, uuid } from './util.js';
import type { Row } from './util.js';

export interface SchaffeMcpContext {
  /** PostgREST base URL (serves schema `api`), e.g. `http://localhost:6742` */
  postgrestUrl: string;
  /** JWT for PostgREST (called before every request; may refresh) */
  token: TokenProvider;
  /** override fetch (tests) */
  fetch?: typeof fetch;
}

export const SERVER_NAME = 'schaffe';
export const SERVER_VERSION = '0.2.0';

const INSTRUCTIONS = `Schaffe is the HR directory of the company (people, org units, reporting lines, change history, growth talks, OKRs, open positions). All tools are read-only.
Data model: people (employees, contractors, interns, working students) with status preboarding|active|leaving|left; org units (company > division > department > team, plus chapters/guilds/projects) form a DAG: each unit has at most one primary parent and may have secondary parents; memberships link people to units (role member|lead|deputy, one primary membership per person); reporting lines are solid (disciplinary manager, a tree up to the CEO) or dotted (matrix/project lead). Everything is time-bounded (valid_from/valid_to, both inclusive); "current" means valid today. For the state at an exact past instant use directory_as_of.
Growth talks: recurring 1:1 development conversations between a person and a host (normally their solid manager), organised in series with a cadence (monthly … annual); talks are scheduled|completed|cancelled|missed, "overdue" = still scheduled more than 14 days after the date; talks have action items (open|done|dropped, open ones are carried over to the next talk). Growth talks are SENSITIVE: the database decides what this caller may see. Metadata (dates, status, coverage, stats, action item titles) is broadly available; talk content (prep, shared notes, summary, action item details) is only returned by get_growth_talk when the caller is the person, the host, their manager or HR — otherwise the tool says so. Never guess or invent content that is not returned; private notes are never available through this server. Use growth_talk_coverage for "who has no talks / is overdue", growth_talk_stats for trends.
OKRs: objectives per year / quarter / month owned by a person or an org unit, with numeric key results (progress 0..1) and an alignment tree (company → division → team → person), a key such as 2026-Q4-ENG-3 and a confidence rating (on_track|at_risk|off_track). Visibility is public / shared / private and enforced by the database; never guess about OKRs that are not returned. Use list_okrs (default: periods containing today) and get_okr. Goals tied to bonus payments are something else and confidential: there is no tool for them.
Open positions: jobs the company wants to fill, each in one org unit with a hiring manager and status draft|open|on_hold|filled|cancelled. Open ones are visible to everyone, the others only to HR, the hiring manager and the unit's leads. Use list_positions.
Start with \`search\` to turn a name, e-mail, employee number, job title or unit code into an id, then use the get_* tools. Dates are YYYY-MM-DD, timestamps ISO 8601.`;

// ─── output shapes (projections of the shared row schemas) ──────────────

const personSummarySchema = personSchema.pick({
  id: true,
  employee_number: true,
  display_name: true,
  email: true,
  job_title: true,
  worker_type: true,
  contractor_company: true,
  status: true,
  location: true,
  start_date: true,
  end_date: true,
  primary_org_unit_id: true,
  primary_org_unit_code: true,
  primary_org_unit_name: true,
  manager_id: true,
  manager_name: true,
  direct_report_count: true,
});
const personDetailSchema = personSchema.omit({ avatar_url: true, created_at: true, updated_at: true });

const personMembershipSchema = membershipSchema.pick({
  org_unit_id: true,
  org_unit_code: true,
  org_unit_name: true,
  org_unit_kind: true,
  role: true,
  is_primary: true,
  allocation_percent: true,
  valid_from: true,
  valid_to: true,
  is_current: true,
});
const managerLineSchema = reportingLineSchema.pick({
  manager_id: true,
  manager_name: true,
  manager_job_title: true,
  line_type: true,
  valid_from: true,
  valid_to: true,
  is_current: true,
});
const reportLineSchema = reportingLineSchema.pick({
  person_id: true,
  person_name: true,
  person_job_title: true,
  line_type: true,
  valid_from: true,
  valid_to: true,
  is_current: true,
});
const attributeSchema = personAttributeSchema.pick({
  attribute_key: true,
  label: true,
  value: true,
  value_type: true,
  valid_from: true,
  valid_to: true,
  is_current: true,
});

const orgUnitSummarySchema = orgUnitSchema.pick({
  id: true,
  code: true,
  name: true,
  kind: true,
  primary_parent_id: true,
  child_count: true,
  member_count: true,
  total_headcount: true,
  lead_person_id: true,
  lead_name: true,
});
const orgUnitDetailSchema = orgUnitSchema.omit({ created_at: true, updated_at: true });
const relatedUnitSchema = orgUnitSchema
  .pick({ id: true, code: true, name: true, kind: true, total_headcount: true, lead_name: true })
  .extend({ edge_type: orgEdgeTypeSchema });
const unitMemberSchema = membershipSchema
  .pick({
    person_id: true,
    person_name: true,
    role: true,
    is_primary: true,
    allocation_percent: true,
    valid_from: true,
    valid_to: true,
  })
  .extend({ job_title: z.string().nullable(), status: personStatusSchema.nullable() });

const treeNodeSchema = orgUnitTreeNodeSchema.extend({
  total_headcount: z.number().int().nullable(),
  lead_name: z.string().nullable(),
});
const treeEdgeSchema = z.object({ parent: z.string(), child: z.string(), edge_type: orgEdgeTypeSchema });

const changeEntrySchema = changeLogEntrySchema
  .pick({
    id: true,
    occurred_at: true,
    table_name: true,
    operation: true,
    row_id: true,
    subject_person_id: true,
    subject_org_unit_id: true,
    changed_fields: true,
  })
  .extend({
    /** e-mail of the actor if known, else the JWT sub (`system:mock-seed`, `service:…`, person uuid) */
    actor: z.string().nullable(),
    changes: z.record(z.string(), z.object({ from: z.unknown(), to: z.unknown() })).optional(),
    data: z.record(z.string(), z.unknown()).optional(),
  });

// ─── helpers ─────────────────────────────────────────────────────────────

const DROP_FROM_DATA = new Set(['created_at', 'updated_at']);
function compactData(data: Row | null): Row | undefined {
  if (!data) return undefined;
  return Object.fromEntries(Object.entries(data).filter(([k]) => !DROP_FROM_DATA.has(k)));
}

/**
 * Creates an MCP server exposing the read-only Schaffe tools. Every tool call goes through PostgREST with
 * the JWT returned by `ctx.token()` — so the data visible to the model is exactly what that role may read.
 */
export function createSchaffeMcpServer(ctx: SchaffeMcpContext): McpServer {
  const pg = new PostgrestClient(ctx.postgrestUrl, ctx.token, ctx.fetch);
  const server = new McpServer(
    { name: SERVER_NAME, title: 'Schaffe HR directory', version: SERVER_VERSION },
    { instructions: INSTRUCTIONS },
  );

  // ── resolvers ──
  async function resolvePerson(args: { person_id?: string; email?: string; employee_number?: string }): Promise<Person> {
    let filters: Filters;
    let label: string;
    if (args.person_id) [filters, label] = [[['id', op.eq(args.person_id)]], `id ${args.person_id}`];
    else if (args.email) [filters, label] = [[['email', op.eq(args.email.trim().toLowerCase())]], `e-mail ${args.email}`];
    else if (args.employee_number)
      [filters, label] = [[['employee_number', op.eq(args.employee_number.trim())]], `employee number ${args.employee_number}`];
    else throw new Error('Provide one of person_id, email or employee_number (use the search tool to find them).');
    const person = await pg.one<Person>('people', filters);
    if (!person) throw new Error(`No person with ${label}. Use the search tool to find the right person.`);
    return person;
  }

  async function resolveUnit(args: { org_unit_id?: string; code?: string }, required: true): Promise<OrgUnit>;
  async function resolveUnit(args: { org_unit_id?: string; code?: string }, required: false): Promise<OrgUnit | null>;
  async function resolveUnit(args: { org_unit_id?: string; code?: string }, required: boolean): Promise<OrgUnit | null> {
    let filters: Filters;
    let label: string;
    if (args.org_unit_id) [filters, label] = [[['id', op.eq(args.org_unit_id)]], `id ${args.org_unit_id}`];
    else if (args.code) [filters, label] = [[['code', op.eq(args.code.trim().toUpperCase())]], `code ${args.code}`];
    else if (required) throw new Error('Provide org_unit_id or code (use list_org_units or search to find them).');
    else return null;
    const unit = await pg.one<OrgUnit>('org_units', filters);
    if (!unit) throw new Error(`No org unit with ${label}. Use list_org_units or search to find the right unit.`);
    return unit;
  }

  /** current-or-upcoming rows unless history is requested */
  const timeFilter = (includeHistory: boolean): Filters =>
    includeHistory ? [] : [['or', op.or(['is_current.is.true', `valid_from.gt.${today()}`])]];

  // ── search ──
  server.registerTool(
    'search',
    {
      title: 'Search people and org units',
      description:
        'Fuzzy search (trigram + prefix) over people (name, e-mail, employee number, job title) and org units (name, code). ' +
        'Use it first to turn a name like "Müller" or "frontend guild" into ids for get_person / get_org_unit. ' +
        'Results are ranked, best first; subtitle is "job title · primary unit" for people and the unit kind/parent for units.',
      inputSchema: {
        q: z.string().trim().min(1).describe('search text, e.g. "müller", "NLG-10497", "ENG-APP", "platform"'),
        kind: searchResultKindSchema.optional().describe('only return people or only org units'),
        limit: z.number().int().min(1).max(50).default(10),
      },
      outputSchema: { results: z.array(searchResultSchema) },
      annotations: READ_ONLY,
    },
    async ({ q, kind, limit }) => {
      const rows = await pg.rpc<SearchResult>('search', { q, max_results: kind ? Math.min(limit * 4, 200) : limit });
      const results = (kind ? rows.filter((r) => r.kind === kind) : rows).slice(0, limit);
      return ok({ results });
    },
  );

  // ── list_people ──
  server.registerTool(
    'list_people',
    {
      title: 'List / filter people',
      description:
        'Directory listing with filters, paging and a total count. Filters combine with AND; list-valued filters match any value. ' +
        'org_unit_id/org_unit_code matches people with a CURRENT membership in that unit (and, by default, in all its descendant units; ' +
        'set primary_only to only match primary memberships). starting_between filters start_date (future = preboarding), ' +
        'leaving_between filters end_date (past = left, future = leaving). Status: preboarding (not started yet), active, ' +
        'leaving (end_date within 90 days), left. Planned last days are visible only to HR and the line managers above the person. Returns compact rows; use get_person for details.',
      inputSchema: {
        q: z.string().trim().min(1).optional().describe('substring match on name, e-mail, job title or employee number'),
        status: z.union([personStatusSchema, z.array(personStatusSchema)]).optional(),
        worker_type: z.union([workerTypeSchema, z.array(workerTypeSchema)]).optional(),
        org_unit_id: uuid.optional(),
        org_unit_code: z.string().optional().describe('alternative to org_unit_id, e.g. "ENG-APP-WEB"'),
        include_descendants: z.boolean().default(true).describe('with an org unit filter: also include its sub-units'),
        primary_only: z.boolean().default(false).describe('with an org unit filter: only primary memberships'),
        location: z.string().optional().describe('office location, e.g. Berlin, Munich, Remote (case-insensitive)'),
        manager_id: uuid.optional().describe('only current solid direct reports of this manager'),
        starting_between: dateRange.optional(),
        leaving_between: dateRange.optional(),
        sort: z.enum(['display_name', 'start_date', 'end_date', 'employee_number']).default('display_name'),
        descending: z.boolean().default(false),
        limit: z.number().int().min(1).max(200).default(25),
        offset: z.number().int().min(0).default(0),
      },
      outputSchema: {
        total: z.number().int().nullable().describe('number of matching people'),
        offset: z.number().int(),
        limit: z.number().int(),
        people: z.array(personSummarySchema),
      },
      annotations: READ_ONLY,
    },
    async (args) => {
      const filters: Filters = [];
      const statuses = asArray(args.status);
      const workerTypes = asArray(args.worker_type);
      if (statuses?.length) filters.push(['status', op.in(statuses)]);
      if (workerTypes?.length) filters.push(['worker_type', op.in(workerTypes)]);
      if (args.location) filters.push(['location', `ilike.${args.location.replace(/[*%]/g, '')}`]);
      if (args.manager_id) filters.push(['manager_id', op.eq(args.manager_id)]);
      if (args.q) filters.push(['or', op.or(ilikeAny(['display_name', 'email', 'job_title', 'employee_number'], args.q))]);
      filters.push(...rangeFilters('start_date', args.starting_between));
      filters.push(...rangeFilters('end_date', args.leaving_between));

      let select = columns(personSummarySchema);
      const unit = await resolveUnit({ org_unit_id: args.org_unit_id, code: args.org_unit_code }, false);
      if (unit) {
        let unitIds = [unit.id];
        if (args.include_descendants) {
          const nodes = await pg.rpc<OrgUnitTreeNode>('org_unit_descendants', { unit_id: unit.id });
          unitIds = [...new Set([unit.id, ...nodes.map((n) => n.id)])];
        }
        select += ',memberships!inner()';
        filters.push(['memberships.is_current', op.is('true')], ['memberships.org_unit_id', op.in(unitIds)]);
        if (args.primary_only) filters.push(['memberships.is_primary', op.is('true')]);
      }

      const dir = args.descending ? 'desc' : 'asc';
      const { rows, total } = await pg.select<Person>('people', {
        select,
        filters,
        order: `${args.sort}.${dir}.nullslast,id.asc`,
        limit: args.limit,
        offset: args.offset,
        count: true,
      });
      return ok({
        total,
        offset: args.offset,
        limit: args.limit,
        people: rows.map((r) => project(personSummarySchema, r)),
      });
    },
  );

  // ── get_person ──
  server.registerTool(
    'get_person',
    {
      title: 'Get a person profile',
      description:
        'Full profile of one person, looked up by person_id, email or employee_number: person fields (status, primary unit, ' +
        'solid manager, tenure), org unit memberships (incl. matrix units like guilds/projects), managers (solid and dotted lines ' +
        'this person reports to), direct_reports (solid) and dotted_reports (people with a dotted line to this person), and custom ' +
        'attributes (seniority, work model, languages, …). By default only current and upcoming memberships/lines/attributes are ' +
        'returned; set include_history for past ones too. For past changes use list_changes with person_id.',
      inputSchema: {
        person_id: uuid.optional(),
        email: z.string().optional(),
        employee_number: z.string().optional().describe('e.g. "NLG-10497"'),
        include_history: z.boolean().default(false),
      },
      outputSchema: {
        person: personDetailSchema,
        memberships: z.array(personMembershipSchema),
        managers: z.array(managerLineSchema),
        direct_reports: z.array(reportLineSchema),
        dotted_reports: z.array(reportLineSchema),
        attributes: z.array(attributeSchema),
      },
      annotations: READ_ONLY,
    },
    async (args) => {
      const person = await resolvePerson(args);
      const time = timeFilter(args.include_history);
      const [memberships, managers, reports, attributes] = await Promise.all([
        pg.select<Membership>('memberships', {
          select: columns(personMembershipSchema),
          filters: [['person_id', op.eq(person.id)], ...time],
          order: 'is_primary.desc,valid_from.desc',
        }),
        pg.select<ReportingLine>('reporting_lines', {
          select: columns(managerLineSchema),
          filters: [['person_id', op.eq(person.id)], ...time],
          order: 'line_type.asc,valid_from.desc',
        }),
        pg.select<ReportingLine>('reporting_lines', {
          select: columns(reportLineSchema),
          filters: [['manager_id', op.eq(person.id)], ...time],
          order: 'person_name.asc',
        }),
        pg.select<PersonAttribute>('person_attributes', {
          select: columns(attributeSchema),
          filters: [['person_id', op.eq(person.id)], ...time],
          order: 'attribute_key.asc,valid_from.desc',
        }),
      ]);
      return ok({
        person: project(personDetailSchema, person),
        memberships: memberships.rows,
        managers: managers.rows,
        direct_reports: reports.rows.filter((r) => r.line_type === 'solid'),
        dotted_reports: reports.rows.filter((r) => r.line_type === 'dotted'),
        attributes: attributes.rows,
      });
    },
  );

  // ── list_org_units ──
  server.registerTool(
    'list_org_units',
    {
      title: 'List org units',
      description:
        'Lists org units (company, divisions, departments, teams, chapters, guilds, projects) with child count, direct member count, ' +
        'total headcount (distinct current people in the unit and all sub-units) and lead. Filter by kind and/or a substring of ' +
        'name, code or description. Sorted by code (codes are hierarchical, e.g. ENG > ENG-APP > ENG-APP-WEB).',
      inputSchema: {
        kind: z.union([orgUnitKindSchema, z.array(orgUnitKindSchema)]).optional(),
        q: z.string().trim().min(1).optional(),
        limit: z.number().int().min(1).max(500).default(100),
        offset: z.number().int().min(0).default(0),
      },
      outputSchema: {
        total: z.number().int().nullable(),
        org_units: z.array(orgUnitSummarySchema),
      },
      annotations: READ_ONLY,
    },
    async (args) => {
      const filters: Filters = [];
      const kinds = asArray(args.kind);
      if (kinds?.length) filters.push(['kind', op.in(kinds)]);
      if (args.q) filters.push(['or', op.or(ilikeAny(['name', 'code', 'description'], args.q))]);
      const { rows, total } = await pg.select<OrgUnit>('org_units', {
        select: columns(orgUnitSummarySchema),
        filters,
        order: 'code.asc',
        limit: args.limit,
        offset: args.offset,
        count: true,
      });
      return ok({ total, org_units: rows });
    },
  );

  // ── get_org_unit ──
  server.registerTool(
    'get_org_unit',
    {
      title: 'Get an org unit',
      description:
        'Details of one org unit by org_unit_id or code: the unit (kind, description, cost center, lead, member_count = direct current ' +
        'members, total_headcount = incl. all sub-units), its parents with edge_type (primary = hierarchical parent, secondary = matrix ' +
        'parent; org units form a DAG), its direct children, and its current direct members (leads first). For the whole subtree use ' +
        'get_org_unit_tree; to list people of the subtree use list_people with org_unit_id.',
      inputSchema: {
        org_unit_id: uuid.optional(),
        code: z.string().optional().describe('e.g. "NLG", "ENG-PLAT"'),
        member_limit: z.number().int().min(0).max(1000).default(100).describe('max members returned (0 = none)'),
      },
      outputSchema: {
        org_unit: orgUnitDetailSchema,
        parents: z.array(relatedUnitSchema),
        children: z.array(relatedUnitSchema),
        members_total: z.number().int().nullable(),
        members: z.array(unitMemberSchema),
      },
      annotations: READ_ONLY,
    },
    async (args) => {
      const unit = await resolveUnit(args, true);
      const [parentEdges, childEdges, members] = await Promise.all([
        pg.select<OrgUnitEdge>('org_unit_edges', { select: 'parent_id,child_id,edge_type', filters: [['child_id', op.eq(unit.id)]] }),
        pg.select<OrgUnitEdge>('org_unit_edges', { select: 'parent_id,child_id,edge_type', filters: [['parent_id', op.eq(unit.id)]] }),
        pg.select<Membership & { people: { job_title: string | null; status: Person['status'] } | null }>('memberships', {
          select: `${columns(unitMemberSchema.omit({ job_title: true, status: true }))},people(job_title,status)`,
          filters: [
            ['org_unit_id', op.eq(unit.id)],
            ['is_current', op.is('true')],
          ],
          order: 'person_name.asc',
          limit: args.member_limit,
          count: true,
        }),
      ]);
      const relatedIds = [...parentEdges.rows.map((e) => e.parent_id), ...childEdges.rows.map((e) => e.child_id)];
      const related = relatedIds.length
        ? (
            await pg.select<OrgUnit>('org_units', {
              select: 'id,code,name,kind,total_headcount,lead_name',
              filters: [['id', op.in(relatedIds)]],
            })
          ).rows
        : [];
      const byId = new Map(related.map((u) => [u.id, u]));
      const relatedUnit = (id: string, edge_type: OrgUnitEdge['edge_type']) => {
        const u = byId.get(id);
        return {
          id,
          code: u?.code ?? '',
          name: u?.name ?? '',
          kind: u?.kind ?? 'team',
          total_headcount: u?.total_headcount ?? 0,
          lead_name: u?.lead_name ?? null,
          edge_type,
        };
      };
      const roleOrder = { lead: 0, deputy: 1, member: 2 } as const;
      return ok({
        org_unit: project(orgUnitDetailSchema, unit),
        parents: parentEdges.rows
          .map((e) => relatedUnit(e.parent_id, e.edge_type))
          .sort((a, b) => a.edge_type.localeCompare(b.edge_type) || a.code.localeCompare(b.code)),
        children: childEdges.rows.map((e) => relatedUnit(e.child_id, e.edge_type)).sort((a, b) => a.code.localeCompare(b.code)),
        members_total: members.total,
        members: members.rows
          .map(({ people, ...m }) => ({
            ...project(unitMemberSchema.omit({ job_title: true, status: true }), m),
            job_title: people?.job_title ?? null,
            status: people?.status ?? null,
          }))
          .sort((a, b) => roleOrder[a.role] - roleOrder[b.role]),
      });
    },
  );

  // ── get_org_unit_tree ──
  server.registerTool(
    'get_org_unit_tree',
    {
      title: 'Org unit subtree / ancestors',
      description:
        'The sub-units (direction "descendants", default) or the parent chain up to the company (direction "ancestors") of an org unit, ' +
        'following primary AND secondary edges (the org chart is a DAG, so a unit can appear under several parents; each unit is listed ' +
        'once with its shortest depth, the start unit at depth 0). Returns nodes (with total headcount and lead) and the edges between ' +
        'them as unit codes with edge_type. Use max_depth to limit the size (e.g. 1 = direct children only).',
      inputSchema: {
        org_unit_id: uuid.optional(),
        code: z.string().optional().describe('e.g. "NLG" for the whole company'),
        direction: z.enum(['descendants', 'ancestors']).default('descendants'),
        max_depth: z.number().int().min(0).max(20).optional(),
      },
      outputSchema: {
        root: z.object({ id: z.string(), code: z.string(), name: z.string() }),
        direction: z.enum(['descendants', 'ancestors']),
        nodes: z.array(treeNodeSchema),
        edges: z.array(treeEdgeSchema),
      },
      annotations: READ_ONLY,
    },
    async (args) => {
      const unit = await resolveUnit(args, true);
      const fn = args.direction === 'ancestors' ? 'org_unit_ancestors' : 'org_unit_descendants';
      const raw = await pg.rpc<OrgUnitTreeNode>(fn, { unit_id: unit.id });
      const nodesById = new Map<string, OrgUnitTreeNode>();
      for (const n of raw) {
        if (args.max_depth !== undefined && n.depth > args.max_depth) continue;
        const prev = nodesById.get(n.id);
        if (!prev || n.depth < prev.depth) nodesById.set(n.id, n);
      }
      const ids = [...nodesById.keys()];
      const [units, edges] = ids.length
        ? await Promise.all([
            pg.select<OrgUnit>('org_units', { select: 'id,total_headcount,lead_name', filters: [['id', op.in(ids)]] }),
            pg.select<OrgUnitEdge>('org_unit_edges', { select: 'parent_id,child_id,edge_type', filters: [['child_id', op.in(ids)]] }),
          ])
        : [{ rows: [] as OrgUnit[] }, { rows: [] as OrgUnitEdge[] }];
      const extra = new Map(units.rows.map((u) => [u.id, u]));
      const nodes = [...nodesById.values()]
        .sort((a, b) => a.depth - b.depth || a.code.localeCompare(b.code))
        .map((n) => ({
          ...project(orgUnitTreeNodeSchema, n),
          total_headcount: extra.get(n.id)?.total_headcount ?? null,
          lead_name: extra.get(n.id)?.lead_name ?? null,
        }));
      const codeOf = (id: string) => nodesById.get(id)?.code;
      const treeEdges = edges.rows
        .filter((e) => nodesById.has(e.parent_id) && nodesById.has(e.child_id))
        .map((e) => ({ parent: codeOf(e.parent_id) as string, child: codeOf(e.child_id) as string, edge_type: e.edge_type }))
        .sort((a, b) => a.parent.localeCompare(b.parent) || a.child.localeCompare(b.child));
      return ok({
        root: { id: unit.id, code: unit.code, name: unit.name },
        direction: args.direction,
        nodes,
        edges: treeEdges,
      });
    },
  );

  // ── get_management_chain ──
  server.registerTool(
    'get_management_chain',
    {
      title: 'Management chain',
      description:
        'The solid-line management chain of a person upwards to the top (CEO): depth 0 is the person, 1 the direct manager, 2 the ' +
        "manager's manager, … Dotted lines are not followed (see get_person.managers for those).",
      inputSchema: {
        person_id: uuid.optional(),
        email: z.string().optional(),
        employee_number: z.string().optional(),
      },
      outputSchema: {
        person: z.object({ id: z.string(), display_name: z.string(), job_title: z.string().nullable() }),
        levels_to_top: z.number().int().describe('number of managers above the person'),
        chain: z.array(managementChainEntrySchema),
      },
      annotations: READ_ONLY,
    },
    async (args) => {
      const person = await resolvePerson(args);
      const chain = (await pg.rpc<ManagementChainEntry>('management_chain', { person_id: person.id })).sort(
        (a, b) => a.depth - b.depth,
      );
      return ok({
        person: { id: person.id, display_name: person.display_name, job_title: person.job_title },
        levels_to_top: chain.reduce((m, c) => Math.max(m, c.depth), 0),
        chain: chain.map((c) => project(managementChainEntrySchema, c)),
      });
    },
  );

  // ── list_changes ──
  server.registerTool(
    'list_changes',
    {
      title: 'Change log',
      description:
        'Audit trail of all changes (newest first). Filter by the person or org unit a change is about (person_id/email, ' +
        'org_unit_id/code — covers changes to the person/unit itself AND to their memberships, reporting lines, attributes, edges), ' +
        'by table and row_id, by time (since/until, inclusive, date or timestamp), operation or actor (e-mail or sub). ' +
        'UPDATEs carry `changes` {field: {from, to}}; INSERT/DELETE carry the row as `data`. Ids in the data can be resolved with ' +
        'get_person / get_org_unit.',
      inputSchema: {
        person_id: uuid.optional(),
        email: z.string().optional().describe('e-mail of the person the changes are about'),
        org_unit_id: uuid.optional(),
        code: z.string().optional().describe('code of the org unit the changes are about'),
        table: auditedTableSchema.optional(),
        row_id: uuid.optional().describe('id of the changed row (for org_unit_edges: the child unit id)'),
        operation: changeOperationSchema.optional(),
        actor: z.string().optional().describe('actor e-mail or sub, e.g. "hr.admin@nordlicht.example"'),
        since: z.string().optional().describe('ISO date or timestamp, e.g. "2026-01-01"'),
        until: z.string().optional().describe('ISO date or timestamp; a bare date includes that whole day'),
        limit: z.number().int().min(1).max(200).default(50),
        offset: z.number().int().min(0).default(0),
      },
      outputSchema: {
        total: z.number().int().nullable(),
        changes: z.array(changeEntrySchema),
      },
      annotations: READ_ONLY,
    },
    async (args) => {
      const filters: Filters = [];
      if (args.person_id || args.email) {
        const person = await resolvePerson({ person_id: args.person_id, email: args.email });
        filters.push(['subject_person_id', op.eq(person.id)]);
      }
      if (args.org_unit_id || args.code) {
        const unit = await resolveUnit({ org_unit_id: args.org_unit_id, code: args.code }, true);
        filters.push(['subject_org_unit_id', op.eq(unit.id)]);
      }
      if (args.table) filters.push(['table_name', op.eq(args.table)]);
      if (args.row_id) filters.push(['row_id', op.eq(args.row_id)]);
      if (args.operation) filters.push(['operation', op.eq(args.operation)]);
      if (args.actor) {
        filters.push(['or', op.or([`actor_email.eq.${quote(args.actor)}`, `actor_sub.eq.${quote(args.actor)}`])]);
      }
      for (const [key, value] of [
        ['since', args.since],
        ['until', args.until],
      ] as const) {
        if (!value) continue;
        if (Number.isNaN(Date.parse(value))) throw new Error(`${key} must be an ISO date or timestamp, got "${value}"`);
      }
      if (args.since) filters.push(['occurred_at', op.gte(args.since)]);
      if (args.until) {
        const bareDate = /^\d{4}-\d{2}-\d{2}$/.test(args.until);
        filters.push(['occurred_at', bareDate ? op.lt(nextDay(args.until)) : op.lte(args.until)]);
      }
      const { rows, total } = await pg.select<ChangeLogEntry>('change_log', {
        filters,
        order: 'occurred_at.desc,id.desc',
        limit: args.limit,
        offset: args.offset,
        count: true,
      });
      const changes = rows.map((r) => {
        const entry: z.infer<typeof changeEntrySchema> = {
          ...project(changeEntrySchema.omit({ actor: true, changes: true, data: true }), r),
          actor: r.actor_email ?? r.actor_sub,
        };
        if (r.operation === 'UPDATE') {
          const fields = r.changed_fields ?? [];
          entry.changes = Object.fromEntries(
            fields.map((f) => [f, { from: r.old_data?.[f] ?? null, to: r.new_data?.[f] ?? null }]),
          );
        } else {
          entry.data = compactData(r.operation === 'DELETE' ? r.old_data : r.new_data);
        }
        return entry;
      });
      return ok({ total, changes });
    },
  );

  // ── headcount_timeline ──
  server.registerTool(
    'headcount_timeline',
    {
      title: 'Headcount timeline',
      description:
        'Monthly headcount for the whole company or one org unit subtree (people with a membership in the unit or its sub-units ' +
        'valid on the day), oldest month first. Per month: headcount at month end (today for the current month), joiners, leavers, ' +
        'employees (everyone except contractors) and contractors.',
      inputSchema: {
        months: z.number().int().min(1).max(120).default(12),
        org_unit_id: uuid.optional(),
        code: z.string().optional().describe('org unit code instead of org_unit_id'),
      },
      outputSchema: {
        org_unit: z.object({ id: z.string(), code: z.string(), name: z.string() }).nullable(),
        points: z.array(headcountPointSchema),
      },
      annotations: READ_ONLY,
    },
    async (args) => {
      const unit = await resolveUnit({ org_unit_id: args.org_unit_id, code: args.code }, false);
      const points = await pg.rpc<HeadcountPoint>('headcount_timeline', { months: args.months, org_unit_id: unit?.id });
      return ok({
        org_unit: unit ? { id: unit.id, code: unit.code, name: unit.name } : null,
        points: points.map((p) => project(headcountPointSchema, p)),
      });
    },
  );

  server.registerTool(
    'directory_as_of',
    {
      title: 'Directory at a point in time',
      description:
        'Who worked in which org unit, department and division, with which job title and solid-line manager, at an exact instant in the ' +
        'past. Rebuilt from the change log: it shows what was recorded at that moment, not corrections made later. One row per person ' +
        'and membership (is_primary marks the main one). Filter by person_id, unit_code (matches the unit, its department or its ' +
        'division as of then) or a name search q. Needs HR rights. Use list_changes to see who made a change and when.',
      inputSchema: {
        as_of: z.iso.datetime({ offset: true }).describe('instant with time zone, e.g. 2026-03-31T23:59:59Z'),
        person_id: uuid.optional(),
        unit_code: z.string().regex(/^[\w-]+$/).optional().describe('e.g. ENG-APP-WEB (team), ENG-APP (department) or ENG (division)'),
        q: z.string().min(2).optional().describe('substring of the name'),
        limit: z.number().int().min(1).max(1000).default(100),
        offset: z.number().int().min(0).default(0),
      },
      outputSchema: { as_of: z.string(), total: z.number().int().nullable(), offset: z.number().int(), limit: z.number().int(), rows: z.array(directoryAsOfRowSchema) },
      annotations: READ_ONLY,
    },
    async (args) => {
      const filters: Filters = [['as_of', args.as_of]];
      if (args.person_id) filters.push(['person_id', op.eq(args.person_id)]);
      if (args.unit_code) filters.push(['or', op.or(['org_unit_code', 'department_code', 'division_code'].map((c) => `${c}.eq.${args.unit_code}`))]);
      if (args.q) filters.push(['or', op.or(ilikeAny(['display_name'], args.q))]);
      const { rows, total } = await pg.select<DirectoryAsOfRow>('rpc/directory_as_of', {
        filters,
        order: 'display_name.asc,person_id.asc,is_primary.desc,org_unit_code.asc',
        limit: args.limit,
        offset: args.offset,
        count: true,
      });
      return ok({ as_of: args.as_of, total, offset: args.offset, limit: args.limit, rows: rows.map((r) => project(directoryAsOfRowSchema, r)) });
    },
  );

  registerGrowthTools(server, pg, { resolvePerson, resolveUnit });
  registerOkrTools(server, pg, { resolvePerson, resolveUnit });
  registerPositionTools(server, pg, { resolveUnit });

  return server;
}

export const TOOL_NAMES = [
  'search',
  'list_people',
  'get_person',
  'list_org_units',
  'get_org_unit',
  'get_org_unit_tree',
  'get_management_chain',
  'list_changes',
  'headcount_timeline',
  'directory_as_of',
  ...GROWTH_TOOL_NAMES,
  ...OKR_TOOL_NAMES,
  ...POSITION_TOOL_NAMES,
] as const;
