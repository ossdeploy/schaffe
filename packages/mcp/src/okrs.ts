/**
 * OKR tools (`okrs` in the API; milestone 3, docs/00_implementation_plan.md §11.5). Read-only. RLS decides visibility:
 * the service role (stdio) sees public okrs only; over HTTP the user's token applies (own, shared, team okrs…).
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { okrKeyResultSchema, goalPeriodSchema, okrSchema, okrShareSchema, okrStatusSchema } from '@schaffe/shared';
import type { Okr, OkrKeyResult, OkrShare, OrgUnit, Person } from '@schaffe/shared';
import { z } from 'zod';
import { ilikeAny, op } from './postgrest.js';
import type { Filters, PostgrestClient } from './postgrest.js';
import { READ_ONLY, asArray, columns, isoDate, ok, project, today, uuid } from './util.js';

export const OKR_TOOL_NAMES = ['list_okrs', 'get_okr'] as const;

export interface OkrResolvers {
  resolvePerson(args: { person_id?: string; email?: string }): Promise<Person>;
  resolveUnit(args: { org_unit_id?: string; code?: string }, required: false): Promise<OrgUnit | null>;
}

const okrSummarySchema = okrSchema.pick({
  id: true,
  title: true,
  period: true,
  period_start: true,
  period_end: true,
  owner_kind: true,
  owner_person_id: true,
  owner_org_unit_id: true,
  owner_name: true,
  parent_id: true,
  parent_title: true,
  visibility: true,
  status: true,
  progress: true,
  key_result_count: true,
  key: true,
  confidence: true,
});
const okrDetailSchema = okrSchema.omit({ created_at: true, can_edit: true });
const keyResultSchema = okrKeyResultSchema.omit({ okr_id: true, created_at: true, sort_order: true });

const VISIBILITY_NOTE =
  'Visibility is enforced by the database: public OKRs are visible to everyone; shared ones to the owner, their manager, ' +
  'HR and named people; private ones only to the owner and creator. OKRs that are not returned may exist — do not guess.';

export function registerOkrTools(server: McpServer, pg: PostgrestClient, { resolvePerson, resolveUnit }: OkrResolvers): void {
  server.registerTool(
    'list_okrs',
    {
      title: 'List OKRs',
      description:
        'OKRs: objectives with measurable key results, per year, quarter or month, owned by a person or an org unit and aligned ' +
        'in a tree (parent_id = the OKR this one contributes to). Returns the key (<period>-<unit code>-<number>, e.g. 2026-Q4-ENG-3), progress (0..1, average of the key results), status ' +
        '(active|achieved|missed|cancelled), confidence (on_track|at_risk|off_track, null = not rated), owner, period and alignment. By default the OKRs whose period contains today; pass ' +
        '`date` for another day or `period_start` for an exact period. Filter by owner person (owner_person_id/owner_email), owner ' +
        'unit (owner_org_unit_id/unit_code), parent_id, period kind, status or a search q in key and title; paging with limit/offset and a total. ' +
        'Use get_okr for the key results and aligned OKRs. ' +
        VISIBILITY_NOTE,
      inputSchema: {
        date: isoDate.optional().describe('OKRs whose period contains this day (default today); ignored with period_start'),
        period_start: isoDate.optional().describe('exact period start, e.g. 2026-10-01 for Q4 2026'),
        period: z.union([goalPeriodSchema, z.array(goalPeriodSchema)]).optional().describe('year | quarter | month'),
        owner_person_id: uuid.optional(),
        owner_email: z.string().optional(),
        owner_org_unit_id: uuid.optional(),
        unit_code: z.string().optional().describe('owner org unit by code, e.g. ENG'),
        parent_id: uuid.optional().describe('OKRs aligned to this OKR'),
        top_level_only: z.boolean().default(false).describe('only OKRs without a parent'),
        status: z.union([okrStatusSchema, z.array(okrStatusSchema)]).optional(),
        q: z.string().min(2).optional().describe('substring of the key or title'),
        limit: z.number().int().min(1).max(200).default(50),
        offset: z.number().int().min(0).default(0),
      },
      outputSchema: {
        total: z.number().int().nullable(),
        offset: z.number().int(),
        limit: z.number().int(),
        okrs: z.array(okrSummarySchema),
      },
      annotations: READ_ONLY,
    },
    async (args) => {
      const filters: Filters = [];
      if (args.period_start) filters.push(['period_start', op.eq(args.period_start)]);
      else if (!args.parent_id) {
        const day = args.date ?? today();
        filters.push(['period_start', op.lte(day)], ['period_end', op.gte(day)]);
      }
      const periods = asArray(args.period);
      if (periods?.length) filters.push(['period', op.in(periods)]);
      if (args.owner_person_id || args.owner_email) {
        filters.push(['owner_person_id', op.eq((await resolvePerson({ person_id: args.owner_person_id, email: args.owner_email })).id)]);
      }
      if (args.owner_org_unit_id || args.unit_code) {
        const unit = await resolveUnit({ org_unit_id: args.owner_org_unit_id, code: args.unit_code }, false);
        if (!unit) throw new Error('Org unit not found. Use search with kind=org_unit to find it.');
        filters.push(['owner_org_unit_id', op.eq(unit.id)]);
      }
      if (args.parent_id) filters.push(['parent_id', op.eq(args.parent_id)]);
      else if (args.top_level_only) filters.push(['parent_id', op.is('null')]);
      const statuses = asArray(args.status);
      if (statuses?.length) filters.push(['status', op.in(statuses)]);
      if (args.q) filters.push(['or', op.or(ilikeAny(['key', 'title'], args.q))]);
      const { rows, total } = await pg.select<Okr>('okrs', {
        select: columns(okrSummarySchema),
        filters,
        order: 'period_start.asc,owner_kind.desc,owner_name.asc,title.asc',
        limit: args.limit,
        offset: args.offset,
        count: true,
      });
      return ok({ total, offset: args.offset, limit: args.limit, okrs: rows.map((r) => project(okrSummarySchema, r)) });
    },
  );

  server.registerTool(
    'get_okr',
    {
      title: 'Get an OKR',
      description:
        'One OKR by okr_id (from list_okrs): key, description, owner, period, visibility, status, progress, confidence, the caller\'s access ' +
        '(owner|manager|creator|shared|hr|public), its key results (start, target and current value, unit, progress 0..1), the parent ' +
        'OKR it is aligned to (null if none or not visible), the aligned child OKRs visible to the caller and, for shared OKRs, ' +
        'the people it is shared with. ' +
        VISIBILITY_NOTE,
      inputSchema: { okr_id: uuid },
      outputSchema: {
        okr: okrDetailSchema,
        key_results: z.array(keyResultSchema),
        parent: okrSummarySchema.nullable(),
        children: z.array(okrSummarySchema),
        shared_with: z.array(okrShareSchema.pick({ person_id: true, person_name: true })),
      },
      annotations: READ_ONLY,
    },
    async ({ okr_id }) => {
      const okr = await pg.one<Okr>('okrs', [['id', op.eq(okr_id)]]);
      if (!okr) throw new Error(`No OKR with id ${okr_id} visible to this caller. Use list_okrs to find OKRs.`);
      const [krs, parent, children, shares] = await Promise.all([
        pg.select<OkrKeyResult>('okr_key_results', { filters: [['okr_id', op.eq(okr_id)]], order: 'sort_order.asc,created_at.asc' }),
        okr.parent_id ? pg.one<Okr>('okrs', [['id', op.eq(okr.parent_id)]], columns(okrSummarySchema)) : Promise.resolve(null),
        pg.select<Okr>('okrs', { select: columns(okrSummarySchema), filters: [['parent_id', op.eq(okr_id)]], order: 'owner_name.asc,title.asc' }),
        pg.select<OkrShare>('okr_shares', { filters: [['okr_id', op.eq(okr_id)]], order: 'person_name.asc' }),
      ]);
      return ok({
        okr: project(okrDetailSchema, okr),
        key_results: krs.rows.map((k) => project(keyResultSchema, k)),
        parent: parent ? project(okrSummarySchema, parent) : null,
        children: children.rows.map((c) => project(okrSummarySchema, c)),
        shared_with: shares.rows.map((s) => ({ person_id: s.person_id, person_name: s.person_name })),
      });
    },
  );
}
