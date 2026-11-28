import crypto from 'node:crypto';
import type { SchaffeRole, PostgrestJwtClaims } from '@schaffe/shared';

const b64url = (input: string | Buffer): string => Buffer.from(input).toString('base64url');

/** HS256 JWT for PostgREST (claims per docs/00_implementation_plan.md §5). */
export function signPostgrestJwt(
  secret: string,
  claims: Omit<PostgrestJwtClaims, 'exp' | 'groups'> & { groups?: string[]; exp?: number },
  ttlSeconds = 3600,
): string {
  const now = Math.floor(Date.now() / 1000);
  const payload = { groups: [], iat: now, exp: now + ttlSeconds, ...claims };
  const head = `${b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64url(JSON.stringify(payload))}`;
  const sig = crypto.createHmac('sha256', secret).update(head).digest('base64url');
  return `${head}.${sig}`;
}

export function serviceJwt(secret: string, role: SchaffeRole = 'schaffe_service', name = 'schaffe-db'): string {
  return signPostgrestJwt(secret, { role, sub: `service:${name}` }, 300);
}
