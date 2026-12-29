/**
 * Open positions tool (milestone 4, docs/00_implementation_plan.md §12.5). Read-only. RLS decides visibility:
 * the service role (stdio) sees open positions only; over HTTP the user's token applies.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { positionSchema, positionStatusSchema, workerTypeSchema } from '@schaffe/shared';
import type { OrgUnitTreeNode, Position } from '@schaffe/shared';
import { z } from 'zod';
import type { OkrResolvers } from './okrs.js';
import { ilikeAny, op } from './postgrest.js';
import type { Filters, PostgrestClient } from './postgrest.js';
import { READ_ONLY, asArray, columns, ok, project, uuid } from './util.js';

export const POSITION_TOOL_NAMES = ['list_positions'] as const;

const rowSchema = positionSchema.omit({ can_edit: true, created_at: true });

export function registerPositionTools(server: McpServer, pg: PostgrestClient, { resolveUnit }: Pick<OkrResolvers, 'resolveUnit'>): void {
  server.registerTool(
    'list_positions',
    {
      title: 'List open positions',
      description:
        'Positions the company wants to fill: title, org unit, hiring manager, location, description, target start date, status ' +
        '(draft|open|on_hold|filled|cancelled), day it was opened, who filled it, whether outsiders see it on the career page (external) and the ads on job boards. By default ' +
        'only open positions; pass `status` for others. Filter by org unit (sub-units included by default), worker type, location ' +
        'or a title search q; paging with limit/offset and a total. Positions that are not open are only visible to HR, the hiring ' +
        'manager and the leads of the unit: others may exist, do not guess.',
      inputSchema: {
        position_id: uuid.optional().describe('one position, whatever its status'),
        status: z.union([positionStatusSchema, z.array(positionStatusSchema)]).optional().describe('default: open'),
        org_unit_id: uuid.optional(),
        unit_code: z.string().optional().describe('org unit by code, e.g. ENG'),
        include_descendants: z.boolean().default(true).describe('also the units below'),
        worker_type: z.union([workerTypeSchema, z.array(workerTypeSchema)]).optional(),
        location: z.string().optional(),
        q: z.string().min(2).optional().describe('substring of the title'),
        limit: z.number().int().min(1).max(200).default(50),
        offset: z.number().int().min(0).default(0),
      },
      outputSchema: { total: z.number().int().nullable(), offset: z.number().int(), limit: z.number().int(), positions: z.array(rowSchema) },
      annotations: READ_ONLY,
    },
    async (args) => {
      const filters: Filters = [];
      if (args.position_id) filters.push(['id', op.eq(args.position_id)]);
      const statuses = asArray(args.status) ?? (args.position_id ? [] : ['open']);
      if (statuses.length) filters.push(['status', op.in(statuses)]);
      if (args.org_unit_id || args.unit_code) {
        const unit = await resolveUnit({ org_unit_id: args.org_unit_id, code: args.unit_code }, false);
        if (!unit) throw new Error('Org unit not found. Use search with kind=org_unit to find it.');
        const ids = args.include_descendants ? (await pg.rpc<OrgUnitTreeNode>('org_unit_descendants', { unit_id: unit.id })).map((u) => u.id) : [unit.id];
        filters.push(['org_unit_id', op.in(ids)]);
      }
      const types = asArray(args.worker_type);
      if (types?.length) filters.push(['worker_type', op.in(types)]);
      if (args.location) filters.push(['location', op.eq(args.location)]);
      if (args.q) filters.push(['or', op.or(ilikeAny(['title'], args.q))]);
      const { rows, total } = await pg.select<Position>('positions', {
        select: columns(rowSchema),
        filters,
        order: 'opened_on.desc.nullsfirst,title.asc,id.asc',
        limit: args.limit,
        offset: args.offset,
        count: true,
      });
      return ok({ total, offset: args.offset, limit: args.limit, positions: rows.map((r) => project(rowSchema, r)) });
    },
  );
}
