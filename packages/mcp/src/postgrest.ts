/**
 * Tiny typed PostgREST client (fetch based). Only what the MCP tools need: reads with filters,
 * ordering, paging, exact counts (`Content-Range`) and RPC calls.
 */

export type TokenProvider = () => Promise<string> | string;

/** A filter value as PostgREST expects it after `column=`, e.g. `eq.foo`, `in.(a,b)`, `gte.2026-01-01`. */
export type FilterValue = string;
/** Filters as `[column | "or" | "and", value]` pairs; the same column may appear multiple times. */
export type Filters = Array<[string, FilterValue | undefined]>;

export interface SelectOptions {
  select?: string;
  filters?: Filters;
  /** e.g. `display_name.asc,id.asc` */
  order?: string;
  limit?: number;
  offset?: number;
  /** request `Prefer: count=exact` and return the total from `Content-Range` */
  count?: boolean;
}

export interface SelectResult<T> {
  rows: T[];
  /** total number of matching rows (only with `count: true`) */
  total: number | null;
}

export class PostgrestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly details?: string | null,
    readonly hint?: string | null,
  ) {
    super(message);
    this.name = 'PostgrestError';
  }
}

/** Quote a value for use inside `in.(…)` / `or=(…)` lists (PostgREST reserved chars: `,.:()"\`). */
export function quote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Filter helpers producing PostgREST operator strings. */
export const op = {
  eq: (v: string | number | boolean): FilterValue => `eq.${v}`,
  neq: (v: string | number | boolean): FilterValue => `neq.${v}`,
  gte: (v: string | number): FilterValue => `gte.${v}`,
  lte: (v: string | number): FilterValue => `lte.${v}`,
  gt: (v: string | number): FilterValue => `gt.${v}`,
  lt: (v: string | number): FilterValue => `lt.${v}`,
  is: (v: 'null' | 'true' | 'false'): FilterValue => `is.${v}`,
  in: (values: readonly string[]): FilterValue => `in.(${values.map(quote).join(',')})`,
  /** case-insensitive substring match (`*` wildcards are added) */
  ilike: (v: string): FilterValue => `ilike.${quote(`*${v}*`)}`,
  /** `or=(a.eq.1,b.ilike.*x*)` — pass the inner conditions, already in `column.op.value` form */
  or: (conditions: readonly string[]): FilterValue => `(${conditions.join(',')})`,
};

/** Builds `column.ilike."*q*"` conditions for `op.or`. */
export const ilikeAny = (columns: readonly string[], q: string): string[] =>
  columns.map((c) => `${c}.ilike.${quote(`*${q}*`)}`);

/** Parse the total out of `Content-Range: 0-24/913` (or `*\/913`). */
export function parseContentRangeTotal(header: string | null): number | null {
  if (!header) return null;
  const total = header.split('/')[1];
  if (!total || total === '*') return null;
  const n = Number(total);
  return Number.isFinite(n) ? n : null;
}

export class PostgrestClient {
  private readonly baseUrl: string;

  constructor(
    baseUrl: string,
    private readonly token: TokenProvider,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async select<T>(relation: string, opts: SelectOptions = {}): Promise<SelectResult<T>> {
    const params = new URLSearchParams();
    if (opts.select) params.set('select', opts.select);
    for (const [key, value] of opts.filters ?? []) if (value !== undefined) params.append(key, value);
    if (opts.order) params.set('order', opts.order);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.offset) params.set('offset', String(opts.offset));
    const headers: Record<string, string> = {};
    if (opts.count) headers.Prefer = 'count=exact';
    const res = await this.request(`/${relation}?${params}`, { method: 'GET', headers });
    const rows = (await res.json()) as T[];
    return { rows, total: opts.count ? parseContentRangeTotal(res.headers.get('content-range')) : null };
  }

  /** First row matching the filters, or `null`. */
  async one<T>(relation: string, filters: Filters, select?: string): Promise<T | null> {
    const { rows } = await this.select<T>(relation, { filters, select, limit: 1 });
    return rows[0] ?? null;
  }

  /** Call `api.<fn>` with named arguments (POST, JSON body). Returns the rows of a set-returning function. */
  async rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T[]> {
    const body = Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined));
    const res = await this.request(`/rpc/${fn}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return (await res.json()) as T[];
  }

  private async request(path: string, init: RequestInit): Promise<Response> {
    const token = await this.token();
    const headers = new Headers(init.headers);
    headers.set('Accept', 'application/json');
    if (token) headers.set('Authorization', `Bearer ${token}`);
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, { ...init, headers, signal: AbortSignal.timeout(15_000) });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new PostgrestError(`PostgREST at ${this.baseUrl} is not reachable: ${reason}`, 0);
    }
    if (!res.ok) throw await toError(res, path);
    return res;
  }
}

async function toError(res: Response, path: string): Promise<PostgrestError> {
  const text = await res.text().catch(() => '');
  let body: { code?: string; message?: string; details?: string | null; hint?: string | null } = {};
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    // not JSON
  }
  const where = path.split('?')[0];
  let message = body.message ?? (text || res.statusText);
  if (res.status === 401) message = `Not authorized (${message}) — the PostgREST token is missing, invalid or expired`;
  if (res.status === 403) message = `Permission denied (${message})`;
  const extra = [body.details && `details: ${body.details}`, body.hint && `hint: ${body.hint}`].filter(Boolean);
  return new PostgrestError(
    `PostgREST ${res.status} on ${where}: ${message}${extra.length ? ` (${extra.join('; ')})` : ''}`,
    res.status,
    body.code,
    body.details,
    body.hint,
  );
}
