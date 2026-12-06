/**
 * Goals & OKRs tools (milestone 3, docs/00_implementation_plan.md §11.5). Read-only. RLS decides visibility:
 * the service role (stdio) sees public goals only; over HTTP the user's token applies (own, shared, team goals…).
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { goalKeyResultSchema, goalPeriodSchema, goalSchema, goalShareSchema, goalStatusSchema } from '@schaffe/shared';
import type { Goal, GoalKeyResult, GoalShare, OrgUnit, Person } from '@schaffe/shared';
import { z } from 'zod';
import { ilikeAny, op } from './postgrest.js';
import type { Filters, PostgrestClient } from './postgrest.js';
import { READ_ONLY, asArray, columns, isoDate, ok, project, today, uuid } from './util.js';

export const GOAL_TOOL_NAMES = ['list_goals', 'get_goal'] as const;

export interface GoalResolvers {
  resolvePerson(args: { person_id?: string; email?: string }): Promise<Person>;
  resolveUnit(args: { org_unit_id?: string; code?: string }, required: false): Promise<OrgUnit | null>;
}

const goalSummarySchema = goalSchema.pick({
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
  child_count: true,
});
const goalDetailSchema = goalSchema.omit({ created_at: true, can_edit: true });
const keyResultSchema = goalKeyResultSchema.omit({ goal_id: true, created_at: true, sort_order: true });

const VISIBILITY_NOTE =
  'Visibility is enforced by the database: public goals are visible to everyone; shared goals to the owner, their manager, ' +
  'HR and named people; private goals only to the owner and creator. Goals that are not returned may exist — do not guess.';

export function registerGoalTools(server: McpServer, pg: PostgrestClient, { resolvePerson, resolveUnit }: GoalResolvers): void {
  server.registerTool(
    'list_goals',
    {
      title: 'List goals (OKRs)',
      description:
        'Goals / objectives with measurable key results, per year, quarter or month, owned by a person or an org unit and aligned ' +
        'in a tree (parent_id = the goal this one contributes to). Returns progress (0..1, average of the key results), status ' +
        '(active|achieved|missed|cancelled), owner, period and alignment. By default the goals whose period contains today; pass ' +
        '`date` for another day or `period_start` for an exact period. Filter by owner person (owner_person_id/owner_email), owner ' +
        'unit (owner_org_unit_id/unit_code), parent_id, period kind, status or a title search q; paging with limit/offset and a total. ' +
        'Use get_goal for the key results and aligned goals. ' +
        VISIBILITY_NOTE,
      inputSchema: {
        date: isoDate.optional().describe('goals whose period contains this day (default today); ignored with period_start'),
        period_start: isoDate.optional().describe('exact period start, e.g. 2026-10-01 for Q4 2026'),
        period: z.union([goalPeriodSchema, z.array(goalPeriodSchema)]).optional().describe('year | quarter | month'),
        owner_person_id: uuid.optional(),
        owner_email: z.string().optional(),
        owner_org_unit_id: uuid.optional(),
        unit_code: z.string().optional().describe('owner org unit by code, e.g. ENG'),
        parent_id: uuid.optional().describe('goals aligned to this goal'),
        top_level_only: z.boolean().default(false).describe('only goals without a parent'),
        status: z.union([goalStatusSchema, z.array(goalStatusSchema)]).optional(),
        q: z.string().min(2).optional().describe('substring of the title'),
        limit: z.number().int().min(1).max(200).default(50),
        offset: z.number().int().min(0).default(0),
      },
      outputSchema: {
        total: z.number().int().nullable(),
        offset: z.number().int(),
        limit: z.number().int(),
        goals: z.array(goalSummarySchema),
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
      if (args.q) filters.push(['or', op.or(ilikeAny(['title'], args.q))]);
      const { rows, total } = await pg.select<Goal>('goals', {
        select: columns(goalSummarySchema),
        filters,
        order: 'period_start.asc,owner_kind.desc,owner_name.asc,title.asc',
        limit: args.limit,
        offset: args.offset,
        count: true,
      });
      return ok({ total, offset: args.offset, limit: args.limit, goals: rows.map((r) => project(goalSummarySchema, r)) });
    },
  );

  server.registerTool(
    'get_goal',
    {
      title: 'Get a goal',
      description:
        'One goal by goal_id (from list_goals): description, owner, period, visibility, status, progress, the caller\'s access ' +
        '(owner|manager|creator|shared|hr|public), its key results (start, target and current value, unit, progress 0..1), the parent ' +
        'goal it is aligned to (null if none or not visible), the aligned child goals visible to the caller and, for shared goals, ' +
        'the people it is shared with. ' +
        VISIBILITY_NOTE,
      inputSchema: { goal_id: uuid },
      outputSchema: {
        goal: goalDetailSchema,
        key_results: z.array(keyResultSchema),
        parent: goalSummarySchema.nullable(),
        children: z.array(goalSummarySchema),
        shared_with: z.array(goalShareSchema.pick({ person_id: true, person_name: true })),
      },
      annotations: READ_ONLY,
    },
    async ({ goal_id }) => {
      const goal = await pg.one<Goal>('goals', [['id', op.eq(goal_id)]]);
      if (!goal) throw new Error(`No goal with id ${goal_id} visible to this caller. Use list_goals to find goals.`);
      const [krs, parent, children, shares] = await Promise.all([
        pg.select<GoalKeyResult>('goal_key_results', { filters: [['goal_id', op.eq(goal_id)]], order: 'sort_order.asc,created_at.asc' }),
        goal.parent_id ? pg.one<Goal>('goals', [['id', op.eq(goal.parent_id)]], columns(goalSummarySchema)) : Promise.resolve(null),
        pg.select<Goal>('goals', { select: columns(goalSummarySchema), filters: [['parent_id', op.eq(goal_id)]], order: 'owner_name.asc,title.asc' }),
        pg.select<GoalShare>('goal_shares', { filters: [['goal_id', op.eq(goal_id)]], order: 'person_name.asc' }),
      ]);
      return ok({
        goal: project(goalDetailSchema, goal),
        key_results: krs.rows.map((k) => project(keyResultSchema, k)),
        parent: parent ? project(goalSummarySchema, parent) : null,
        children: children.rows.map((c) => project(goalSummarySchema, c)),
        shared_with: shares.rows.map((s) => ({ person_id: s.person_id, person_name: s.person_name })),
      });
    },
  );
}
