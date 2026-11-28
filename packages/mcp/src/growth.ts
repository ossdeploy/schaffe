/**
 * Growth talk tools (milestone 2, docs/00_implementation_plan.md §10.5). Read-only, metadata first:
 * - lists / coverage / stats use the `_meta` views and the coverage / stats RPCs (readable by every role, incl. kollege_service);
 * - only `get_growth_talk` tries the content view `api.growth_talks` and falls back to metadata when the caller's token may not
 *   read it (403 for kollege_service, no row for unrelated employees).
 * Private notes (`api.growth_talk_private_notes`) are never read.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  growthActionItemMetaSchema,
  growthActionItemStatusSchema,
  growthCoverageRowSchema,
  growthSectionOwnerSchema,
  growthTalkMetaSchema,
  growthTalkSchema,
  growthTalkStatsPointSchema,
  growthTalkStatusSchema,
} from '@kollege/shared';
import type {
  GrowthActionItem,
  GrowthActionItemMeta,
  GrowthCoverageRow,
  GrowthSectionOwner,
  GrowthTalk,
  GrowthTalkMeta,
  GrowthTalkStatsPoint,
  GrowthTalkTemplate,
  OrgUnit,
  Person,
} from '@kollege/shared';
import { z } from 'zod';
import { PostgrestError, op } from './postgrest.js';
import type { Filters, PostgrestClient } from './postgrest.js';
import { READ_ONLY, asArray, columns, isoDate, nextDay, ok, project, uuid } from './util.js';

export const GROWTH_TOOL_NAMES = [
  'list_growth_talks',
  'get_growth_talk',
  'growth_talk_coverage',
  'growth_talk_stats',
  'list_action_items',
] as const;

export interface GrowthResolvers {
  resolvePerson(args: { person_id?: string; email?: string }): Promise<Person>;
  resolveUnit(args: { org_unit_id?: string; code?: string }, required: false): Promise<OrgUnit | null>;
}

// ─── output shapes ─────────────────────────────────────────────────────

const talkSummarySchema = growthTalkMetaSchema.pick({
  id: true,
  series_id: true,
  person_id: true,
  person_name: true,
  host_id: true,
  host_name: true,
  title: true,
  template_name: true,
  cadence: true,
  scheduled_at: true,
  duration_minutes: true,
  status: true,
  completed_at: true,
  is_overdue: true,
  open_action_items: true,
});
const talkDetailSchema = growthTalkMetaSchema.omit({ created_at: true, updated_at: true });

const actionItemSchema = growthActionItemMetaSchema.pick({
  id: true,
  talk_id: true,
  talk_scheduled_at: true,
  person_id: true,
  owner_id: true,
  owner_name: true,
  title: true,
  due_date: true,
  status: true,
  done_at: true,
  carried_over_from_id: true,
});
const talkActionItemSchema = actionItemSchema
  .omit({ talk_id: true, talk_scheduled_at: true, person_id: true })
  .extend({ details: z.string().nullable().optional().describe('only present when the talk content is visible to the caller') });

const sectionSchema = z.object({
  key: z.string(),
  title: z.string(),
  owner: growthSectionOwnerSchema.nullable().describe('who fills the section (person | host | shared); null for keys not in the template'),
  person_prep: z.string().nullable().describe("the person's preparation (null = empty or not shared yet)"),
  host_prep: z.string().nullable().describe("the host's preparation (null = empty or not shared yet)"),
  shared_notes: z.string().nullable().describe('notes both wrote together during the talk'),
});

const talkContentSchema = growthTalkSchema
  .pick({ my_relation: true, prep_shared_at: true, summary: true, mood: true })
  .extend({ sections: z.array(sectionSchema) });

const coverageRowSchema = growthCoverageRowSchema.omit({ primary_org_unit_id: true, manager_id: true, host_id: true });

const coverageSummarySchema = z.object({
  people: z.number().int().describe('current employees in scope (active|leaving, contractors excluded)'),
  with_series: z.number().int(),
  without_series: z.number().int(),
  coverage_percent: z.number().nullable().describe('with_series / people × 100'),
  overdue: z.number().int().describe('people whose next talk is still scheduled > 14 days after its date'),
  overdue_percent: z.number().nullable(),
  never_completed: z.number().int().describe('people without any completed talk'),
});

const unitRefSchema = z.object({ id: z.string(), code: z.string(), name: z.string() }).nullable();

// ─── helpers ───────────────────────────────────────────────────────────

const pct = (n: number, d: number): number | null => (d ? Math.round((n / d) * 1000) / 10 : null);
const isForbidden = (err: unknown): boolean => err instanceof PostgrestError && (err.status === 403 || err.status === 401);
const dateOrTimestamp = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'must be an ISO date or timestamp');

/** `to` as a bare date includes the whole day */
function scheduledRange(from?: string, to?: string): Filters {
  const filters: Filters = [];
  if (from) filters.push(['scheduled_at', op.gte(from)]);
  if (to) filters.push(['scheduled_at', /^\d{4}-\d{2}-\d{2}$/.test(to) ? op.lt(nextDay(to)) : op.lte(to)]);
  return filters;
}

const PRIVACY_NOTE =
  'Growth talks are sensitive: the database (RLS) decides what the caller may see; private notes are never available here.';

export function registerGrowthTools(server: McpServer, pg: PostgrestClient, { resolvePerson, resolveUnit }: GrowthResolvers): void {
  const personId = async (id?: string, email?: string): Promise<string | undefined> =>
    id || email ? (await resolvePerson({ person_id: id, email })).id : undefined;

  // ── list_growth_talks ──
  server.registerTool(
    'list_growth_talks',
    {
      title: 'List growth talks',
      description:
        'Growth talks (recurring 1:1 development conversations between a person and their host, usually the solid manager), ' +
        'METADATA ONLY: date, status (scheduled|completed|cancelled|missed), overdue flag (still scheduled > 14 days after the date), ' +
        'host, template, cadence and number of open action items. Filter by the person (person_id/person_email), the host ' +
        '(host_id/host_email), status, scheduled date range (from/to, inclusive) or overdue_only; paging with limit/offset and a total. ' +
        'Newest first by default. For notes, summary and action items of one talk use get_growth_talk. ' +
        PRIVACY_NOTE,
      inputSchema: {
        person_id: uuid.optional().describe('the person the talks are about'),
        person_email: z.string().optional(),
        host_id: uuid.optional().describe('the host (usually the manager) of the talks'),
        host_email: z.string().optional(),
        status: z.union([growthTalkStatusSchema, z.array(growthTalkStatusSchema)]).optional(),
        from: dateOrTimestamp.optional().describe('scheduled_at ≥ this ISO date / timestamp'),
        to: dateOrTimestamp.optional().describe('scheduled_at ≤ this (a bare date includes the whole day)'),
        overdue_only: z.boolean().default(false),
        order: z.enum(['newest', 'oldest']).default('newest').describe('by scheduled_at'),
        limit: z.number().int().min(1).max(200).default(25),
        offset: z.number().int().min(0).default(0),
      },
      outputSchema: {
        total: z.number().int().nullable().describe('number of matching talks'),
        offset: z.number().int(),
        limit: z.number().int(),
        talks: z.array(talkSummarySchema),
      },
      annotations: READ_ONLY,
    },
    async (args) => {
      const [pid, hid] = await Promise.all([personId(args.person_id, args.person_email), personId(args.host_id, args.host_email)]);
      const filters: Filters = [];
      if (pid) filters.push(['person_id', op.eq(pid)]);
      if (hid) filters.push(['host_id', op.eq(hid)]);
      const statuses = asArray(args.status);
      if (statuses?.length) filters.push(['status', op.in(statuses)]);
      if (args.overdue_only) filters.push(['is_overdue', op.is('true')]);
      filters.push(...scheduledRange(args.from, args.to));
      const dir = args.order === 'oldest' ? 'asc' : 'desc';
      const { rows, total } = await pg.select<GrowthTalkMeta>('growth_talks_meta', {
        select: columns(talkSummarySchema),
        filters,
        order: `scheduled_at.${dir},id.asc`,
        limit: args.limit,
        offset: args.offset,
        count: true,
      });
      return ok({ total, offset: args.offset, limit: args.limit, talks: rows.map((r) => project(talkSummarySchema, r)) });
    },
  );

  // ── get_growth_talk ──
  server.registerTool(
    'get_growth_talk',
    {
      title: 'Get a growth talk',
      description:
        'One growth talk by talk_id (from list_growth_talks, growth_talk_coverage.next_talk_id or list_action_items): metadata ' +
        '(person, host, date, status, overdue, cadence, template) and its action items. The CONTENT — per template section the ' +
        "person's prep, the host's prep and the shared notes, plus summary and the person's mood (1-5) — is included only if the " +
        "caller's token may read it (the person, the host, the person's current solid manager, HR). Otherwise content is null and " +
        'content_visible=false with a note; do not speculate about what the content says. Prep of the other party stays hidden until ' +
        'prep_shared_at (3 days before the talk). ' +
        PRIVACY_NOTE,
      inputSchema: { talk_id: uuid },
      outputSchema: {
        talk: talkDetailSchema,
        content_visible: z.boolean(),
        content_note: z.string().nullable(),
        content: talkContentSchema.nullable(),
        action_items: z.array(talkActionItemSchema),
      },
      annotations: READ_ONLY,
    },
    async ({ talk_id }) => {
      const byId: Filters = [['id', op.eq(talk_id)]];
      let full: GrowthTalk | null = null;
      try {
        full = await pg.one<GrowthTalk>('growth_talks', byId);
      } catch (err) {
        if (!isForbidden(err)) throw err;
      }
      const meta = full ?? (await pg.one<GrowthTalkMeta>('growth_talks_meta', byId));
      if (!meta) throw new Error(`No growth talk with id ${talk_id} visible to this caller. Use list_growth_talks to find talks.`);

      const itemFilters: Filters = [['talk_id', op.eq(talk_id)]];
      const itemOrder = 'status.asc,due_date.asc.nullslast,created_at.asc';
      let items: Array<GrowthActionItemMeta & { details?: string | null }> = [];
      let detailsVisible = false;
      if (full) {
        try {
          items = (await pg.select<GrowthActionItem>('growth_talk_action_items', { filters: itemFilters, order: itemOrder })).rows;
          detailsVisible = true;
        } catch (err) {
          if (!isForbidden(err)) throw err;
        }
      }
      if (!detailsVisible) {
        items = (await pg.select<GrowthActionItemMeta>('growth_talk_action_items_meta', { filters: itemFilters, order: itemOrder }))
          .rows;
      }

      let content: z.infer<typeof talkContentSchema> | null = null;
      if (full) {
        const template = await pg.one<GrowthTalkTemplate>('growth_talk_templates', [['id', op.eq(full.template_id)]], 'sections');
        const maps = { person_prep: full.person_prep ?? {}, host_prep: full.host_prep ?? {}, shared_notes: full.shared_notes ?? {} };
        const sections: Array<{ key: string; title: string; owner: GrowthSectionOwner | null }> = (template?.sections ?? []).map(
          (s) => ({ key: s.key, title: s.title, owner: s.owner }),
        );
        const known = new Set(sections.map((s) => s.key));
        for (const key of new Set(Object.values(maps).flatMap((m) => Object.keys(m)))) {
          if (!known.has(key)) sections.push({ key, title: key, owner: null });
        }
        const text = (v: string | null | undefined) => (v && v.trim() ? v : null);
        content = {
          my_relation: full.my_relation,
          prep_shared_at: full.prep_shared_at,
          summary: full.summary,
          mood: full.mood,
          sections: sections
            .map((s) => ({
              ...s,
              person_prep: text(maps.person_prep[s.key]),
              host_prep: text(maps.host_prep[s.key]),
              shared_notes: text(maps.shared_notes[s.key]),
            }))
            .filter((s) => s.person_prep || s.host_prep || s.shared_notes || known.has(s.key)),
        };
      }
      const hiddenPrep = full && (full.person_prep === null || full.host_prep === null);
      return ok({
        talk: project(talkDetailSchema, meta),
        content_visible: content !== null,
        content_note: content
          ? hiddenPrep
            ? `Some preparation is not shared yet (visible to all participants from ${full?.prep_shared_at}).`
            : null
          : 'Content not visible to this caller (only the person, the host, their manager and HR may read prep, notes, summary and mood); metadata and action item titles only.',
        content,
        action_items: items.map((i) => {
          const row: z.infer<typeof talkActionItemSchema> = project(talkActionItemSchema.omit({ details: true }), i);
          if (detailsVisible) row.details = i.details ?? null;
          return row;
        }),
      });
    },
  );

  // ── growth_talk_coverage ──
  server.registerTool(
    'growth_talk_coverage',
    {
      title: 'Growth talk coverage',
      description:
        'Who has regular growth talks? One row per current employee in the caller\'s scope (HR / service: everyone, optionally one ' +
        "org unit subtree by primary membership; managers: their solid reports at any depth; contractors excluded) with cadence, last " +
        'completed and next scheduled talk, host, days since the last talk, has_series (an active recurring series exists) and ' +
        'is_overdue. Returns a summary over the whole scope (coverage %, overdue count) plus the rows matching overdue_only / has_series, ' +
        'sorted overdue first, then people without series, then longest since the last talk; rows are capped by limit. Metadata only. ' +
        PRIVACY_NOTE,
      inputSchema: {
        org_unit_id: uuid.optional(),
        code: z.string().optional().describe('org unit code instead of org_unit_id, e.g. "ENG"'),
        overdue_only: z.boolean().default(false),
        has_series: z.boolean().optional().describe('true = only people with an active series, false = only people without one'),
        limit: z.number().int().min(0).max(500).default(50).describe('max rows returned (0 = summary only)'),
        offset: z.number().int().min(0).default(0),
      },
      outputSchema: {
        org_unit: unitRefSchema,
        summary: coverageSummarySchema,
        matching: z.number().int().describe('rows matching the row filters (before limit)'),
        rows: z.array(coverageRowSchema),
      },
      annotations: READ_ONLY,
    },
    async (args) => {
      const unit = await resolveUnit({ org_unit_id: args.org_unit_id, code: args.code }, false);
      const all = await pg.rpc<GrowthCoverageRow>('growth_talk_coverage', { org_unit_id: unit?.id });
      const withSeries = all.filter((r) => r.has_series).length;
      const overdue = all.filter((r) => r.is_overdue).length;
      const summary = {
        people: all.length,
        with_series: withSeries,
        without_series: all.length - withSeries,
        coverage_percent: pct(withSeries, all.length),
        overdue,
        overdue_percent: pct(overdue, all.length),
        never_completed: all.filter((r) => !r.last_completed_at).length,
      };
      const matching = all
        .filter((r) => (!args.overdue_only || r.is_overdue) && (args.has_series === undefined || r.has_series === args.has_series))
        .sort(
          (a, b) =>
            Number(b.is_overdue) - Number(a.is_overdue) ||
            Number(a.has_series) - Number(b.has_series) ||
            (b.days_since_last ?? Infinity) - (a.days_since_last ?? Infinity) ||
            a.display_name.localeCompare(b.display_name),
        );
      return ok({
        org_unit: unit ? { id: unit.id, code: unit.code, name: unit.name } : null,
        summary,
        matching: matching.length,
        rows: matching.slice(args.offset, args.offset + args.limit).map((r) => project(coverageRowSchema, r)),
      });
    },
  );

  // ── growth_talk_stats ──
  server.registerTool(
    'growth_talk_stats',
    {
      title: 'Growth talk statistics',
      description:
        'Monthly growth talk counts (by month of the scheduled date, oldest first): completed, cancelled, missed, still scheduled, and ' +
        'the average mood of completed talks (null for the service role and, for non-HR callers, months with < 3 ratings) — over the ' +
        "same scope as growth_talk_coverage (company-wide or one org unit subtree for HR / service; the caller's reports otherwise). " +
        'Also returns totals and the completion rate (completed / (completed + cancelled + missed)). ' +
        PRIVACY_NOTE,
      inputSchema: {
        months: z.number().int().min(1).max(60).default(12),
        org_unit_id: uuid.optional(),
        code: z.string().optional().describe('org unit code instead of org_unit_id'),
      },
      outputSchema: {
        org_unit: unitRefSchema,
        totals: z.object({
          completed: z.number().int(),
          cancelled: z.number().int(),
          missed: z.number().int(),
          scheduled: z.number().int(),
          completion_rate_percent: z.number().nullable(),
        }),
        points: z.array(growthTalkStatsPointSchema),
      },
      annotations: READ_ONLY,
    },
    async (args) => {
      const unit = await resolveUnit({ org_unit_id: args.org_unit_id, code: args.code }, false);
      const points = (await pg.rpc<GrowthTalkStatsPoint>('growth_talk_stats', { months: args.months, org_unit_id: unit?.id })).map(
        (p) => ({ ...project(growthTalkStatsPointSchema, p), avg_mood: p.avg_mood === null ? null : Number(p.avg_mood) }),
      );
      const sum = (k: 'completed' | 'cancelled' | 'missed' | 'scheduled') => points.reduce((n, p) => n + p[k], 0);
      const [completed, cancelled, missed, scheduled] = [sum('completed'), sum('cancelled'), sum('missed'), sum('scheduled')];
      return ok({
        org_unit: unit ? { id: unit.id, code: unit.code, name: unit.name } : null,
        totals: {
          completed,
          cancelled,
          missed,
          scheduled,
          completion_rate_percent: pct(completed, completed + cancelled + missed),
        },
        points,
      });
    },
  );

  // ── list_action_items ──
  server.registerTool(
    'list_action_items',
    {
      title: 'List growth talk action items',
      description:
        'Action items agreed in growth talks (title, owner, due date, status open|done|dropped, the talk they belong to). Filter by the ' +
        "talk's person (person_id/person_email), the owner (owner_id/owner_email), status, talk_id or due_before (due_date < date). " +
        'Open items are carried over to the next talk as linked copies (carried_over_from_id) that share one state; by default ' +
        'latest_only lists each item once (its newest copy). Sorted by due date (no due date last), then newest talk. Item details ' +
        'are not included — use get_growth_talk (content-level access required). ' +
        PRIVACY_NOTE,
      inputSchema: {
        person_id: uuid.optional().describe('the person whose growth talks the items come from'),
        person_email: z.string().optional(),
        owner_id: uuid.optional().describe('who is responsible for the item (the person or the host)'),
        owner_email: z.string().optional(),
        status: z.union([growthActionItemStatusSchema, z.array(growthActionItemStatusSchema)]).optional(),
        talk_id: uuid.optional(),
        due_before: isoDate.optional().describe('only items with due_date < this date (excludes items without due date)'),
        latest_only: z.boolean().default(true).describe('skip items that were carried over into a later talk'),
        limit: z.number().int().min(1).max(200).default(50),
        offset: z.number().int().min(0).default(0),
      },
      outputSchema: {
        total: z.number().int().nullable(),
        action_items: z.array(actionItemSchema),
      },
      annotations: READ_ONLY,
    },
    async (args) => {
      const [pid, oid] = await Promise.all([personId(args.person_id, args.person_email), personId(args.owner_id, args.owner_email)]);
      const filters: Filters = [];
      if (pid) filters.push(['person_id', op.eq(pid)]);
      if (oid) filters.push(['owner_id', op.eq(oid)]);
      if (args.talk_id) filters.push(['talk_id', op.eq(args.talk_id)]);
      const statuses = asArray(args.status);
      if (statuses?.length) filters.push(['status', op.in(statuses)]);
      if (args.due_before) filters.push(['due_date', op.lt(args.due_before)]);
      let select = columns(actionItemSchema);
      if (args.latest_only) {
        // anti-join: no later copy points at this item
        select += ',carried_to:growth_talk_action_items_meta!carried_over_from_id(id)';
        filters.push(['carried_to', op.is('null')]);
      }
      const { rows, total } = await pg.select<GrowthActionItemMeta>('growth_talk_action_items_meta', {
        select,
        filters,
        order: 'due_date.asc.nullslast,talk_scheduled_at.desc,id.asc',
        limit: args.limit,
        offset: args.offset,
        count: true,
      });
      return ok({ total, action_items: rows.map((r) => project(actionItemSchema, r)) });
    },
  );
}
