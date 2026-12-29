/**
 * HTTP layer. Every request carries `X-Requested-With: schaffe` (CSRF guard of the BFF) and
 * same-origin cookies. A 401 from a data endpoint sends the user to /login (returnTo preserved).
 */

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

export function loginUrl(returnTo = currentPath()): string {
  const safe = returnTo.startsWith('/login') ? '/people' : returnTo;
  return `/login?returnTo=${encodeURIComponent(safe)}`;
}

const currentPath = () => window.location.pathname + window.location.search;

let redirecting = false;
function redirectToLogin() {
  if (redirecting || window.location.pathname === '/login') return;
  redirecting = true;
  window.location.assign(loginUrl());
}

export interface FetchOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** default true: on 401 navigate to /login */
  redirectOn401?: boolean;
}

export async function apiFetch(path: string, opts: FetchOptions = {}): Promise<Response> {
  const { body, redirectOn401 = true, headers, ...init } = opts;
  const h = new Headers(headers);
  h.set('X-Requested-With', 'schaffe');
  if (!h.has('Accept')) h.set('Accept', 'application/json');
  const isFile = body instanceof Blob;
  if (body !== undefined) h.set('Content-Type', isFile ? body.type : 'application/json');
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: h,
    body: body === undefined || isFile ? body : JSON.stringify(body),
  });
  if (res.status === 401 && redirectOn401) {
    redirectToLogin();
    throw new ApiError(401, 'Session expired — redirecting to login');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      /* not json */
    }
    const bodyMsg = parsed && typeof parsed === 'object' && 'message' in parsed ? (parsed as { message: unknown }).message : undefined;
    const msg = typeof bodyMsg === 'string' && bodyMsg ? bodyMsg : `${res.status} ${res.statusText}`;
    throw new ApiError(res.status, msg, parsed);
  }
  return res;
}

export async function apiJson<T>(path: string, opts?: FetchOptions): Promise<T> {
  const res = await apiFetch(path, opts);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

// ─── PostgREST helper ────────────────────────────────────────────────────

export type RestParam = string | number | boolean | null | undefined;

export interface RestOptions {
  /** query params; `undefined`/`null`/'' are dropped. Arrays repeat the key. */
  params?: Record<string, RestParam | RestParam[]>;
  /** send `Prefer: count=exact` and return the total from `Content-Range` */
  count?: boolean;
  signal?: AbortSignal;
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** extra `Prefer` directive, e.g. `return=representation` for POST/PATCH */
  prefer?: string;
}

export interface RestResult<T> {
  data: T;
  /** total row count (only with `count: true`) */
  total: number | null;
}

export function restUrl(path: string, params?: RestOptions['params']): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) {
    for (const item of Array.isArray(v) ? v : [v]) {
      if (item === undefined || item === null || item === '') continue;
      qs.append(k, String(item));
    }
  }
  const q = qs.toString();
  return `/api/rest/${path.replace(/^\//, '')}${q ? `?${q}` : ''}`;
}

/** Typed PostgREST call: `rest<Person[]>('people', { params: { limit: 50 }, count: true })`. */
export async function rest<T>(path: string, opts: RestOptions = {}): Promise<RestResult<T>> {
  const headers: Record<string, string> = {};
  const prefer = [opts.count ? 'count=exact' : '', opts.prefer ?? ''].filter(Boolean).join(', ');
  if (prefer) headers.Prefer = prefer;
  const res = await apiFetch(restUrl(path, opts.params), {
    method: opts.method ?? 'GET',
    headers,
    signal: opts.signal,
    body: opts.body,
  });
  const text = res.status === 204 ? '' : await res.text();
  const data = (text ? JSON.parse(text) : undefined) as T;
  return { data, total: opts.count ? parseContentRange(res.headers.get('Content-Range')) : null };
}

/** `0-49/893` or `*\/893` → 893 */
export function parseContentRange(header: string | null): number | null {
  if (!header) return null;
  const total = header.split('/')[1];
  if (!total || total === '*') return null;
  const n = Number(total);
  return Number.isFinite(n) ? n : null;
}

/** Fetch all rows of a resource, paging by 1000 (PostgREST max rows). */
export async function restAll<T>(path: string, params: RestOptions['params'] = {}, signal?: AbortSignal): Promise<T[]> {
  const PAGE = 1000;
  const out: T[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data } = await rest<T[]>(path, { params: { ...params, limit: PAGE, offset }, signal });
    out.push(...data);
    if (data.length < PAGE) return out;
  }
}

/** Count-only query (no rows transferred beyond one id). */
export async function restCount(path: string, params: RestOptions['params'] = {}, signal?: AbortSignal): Promise<number> {
  const { total } = await rest<unknown[]>(path, { params: { select: 'id', ...params, limit: 1 }, count: true, signal });
  return total ?? 0;
}

/** Quote a value for PostgREST filter syntax (`or=(...)`, `in.(...)`). */
export function pgQuote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export const inList = (values: readonly string[]) => `in.(${values.map(pgQuote).join(',')})`;
