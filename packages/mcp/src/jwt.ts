import crypto from 'node:crypto';
import type { KollegeRole } from '@kollege/shared';

const b64url = (input: string | Buffer): string => Buffer.from(input).toString('base64url');

export interface MintedJwt {
  token: string;
  /** unix seconds */
  exp: number;
}

/** HS256 JWT for PostgREST (claims per docs/00_implementation_plan.md §5; same as packages/db/src/jwt.ts). */
export function signPostgrestJwt(
  secret: string,
  claims: { role: KollegeRole; sub: string; email?: string; name?: string; groups?: string[] },
  ttlSeconds = 3600,
): MintedJwt {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + ttlSeconds;
  const payload = { groups: [], ...claims, iat: now, exp };
  const head = `${b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64url(JSON.stringify(payload))}`;
  const sig = crypto.createHmac('sha256', secret).update(head).digest('base64url');
  return { token: `${head}.${sig}`, exp };
}

/**
 * Token provider that mints a `kollege_service` JWT and re-mints it shortly before it expires.
 * Suitable as `ctx.token` of `createKollegeMcpServer`.
 */
export function serviceTokenProvider(
  secret: string,
  { sub = 'service:mcp-stdio', ttlSeconds = 3600, refreshBeforeSeconds = 120 } = {},
): () => string {
  let current: MintedJwt | undefined;
  return () => {
    const now = Math.floor(Date.now() / 1000);
    if (!current || current.exp - now <= refreshBeforeSeconds) {
      current = signPostgrestJwt(secret, { role: 'kollege_service', sub, name: 'Kollege MCP (stdio)' }, ttlSeconds);
    }
    return current.token;
  };
}
