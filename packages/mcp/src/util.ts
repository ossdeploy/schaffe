import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { op } from './postgrest.js';
import type { Filters } from './postgrest.js';

export const READ_ONLY: ToolAnnotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export type Row = Record<string, unknown>;

/** Copy exactly the keys of `schema` from `row` (missing → null). */
export function project<S extends z.ZodObject>(schema: S, row: object): z.infer<S> {
  const src = row as Row;
  const out: Row = {};
  for (const key of Object.keys(schema.shape)) out[key] = key in src ? src[key] : null;
  return out as z.infer<S>;
}

/** PostgREST `select` list of the schema's keys. */
export const columns = (schema: z.ZodObject): string => Object.keys(schema.shape).join(',');

export function ok<T extends Row>(data: T): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
}

export const today = (): string => new Date().toISOString().slice(0, 10);
export const asArray = <T>(v: T | T[] | undefined): T[] | undefined => (v === undefined ? undefined : Array.isArray(v) ? v : [v]);

export const uuid = z.guid();
export const isoDate = z.iso.date();
export const dateRange = z
  .object({
    from: isoDate.optional().describe('inclusive lower bound, YYYY-MM-DD'),
    to: isoDate.optional().describe('inclusive upper bound, YYYY-MM-DD'),
  })
  .describe('date range; either bound may be omitted');

export function rangeFilters(column: string, range: { from?: string; to?: string } | undefined): Filters {
  if (!range) return [];
  return [
    [column, range.from ? op.gte(range.from) : undefined],
    [column, range.to ? op.lte(range.to) : undefined],
  ];
}

export function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
