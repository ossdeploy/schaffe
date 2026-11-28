/**
 * HS256 JWTs for PostgREST (claims per docs/00_implementation_plan.md §5). Same logic as
 * packages/db/src/jwt.ts (node:crypto, no dependency), plus verification for dev bearer tokens.
 */
import crypto from 'node:crypto';
import { postgrestJwtClaimsSchema, type PostgrestJwtClaims } from '@kollege/shared';

const b64url = (input: string | Buffer): string => Buffer.from(input).toString('base64url');

export type PostgrestClaimsInput = Omit<PostgrestJwtClaims, 'exp' | 'groups' | 'iat'> & { groups?: string[] };

export function signPostgrestJwt(secret: string, claims: PostgrestClaimsInput, ttlSeconds = 300, now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const payload: PostgrestJwtClaims = { groups: [], ...claims, iat, exp: iat + ttlSeconds };
  const head = `${b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64url(JSON.stringify(payload))}`;
  const sig = crypto.createHmac('sha256', secret).update(head).digest('base64url');
  return `${head}.${sig}`;
}

/** Verifies an HS256 PostgREST JWT (signature, `exp`, claim shape). Returns null when invalid. */
export function verifyPostgrestJwt(secret: string, token: string, now = Date.now()): PostgrestJwtClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [h, p, s] = parts as [string, string, string];
  try {
    const header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8')) as { alg?: string };
    if (header.alg !== 'HS256') return null;
    const expected = crypto.createHmac('sha256', secret).update(`${h}.${p}`).digest();
    const actual = Buffer.from(s, 'base64url');
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
    const parsed = postgrestJwtClaimsSchema.safeParse(JSON.parse(Buffer.from(p, 'base64url').toString('utf8')));
    if (!parsed.success) return null;
    if (parsed.data.exp * 1000 <= now) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

/** Minted token + expiry, cached per session / bearer so a burst of requests reuses one JWT. */
export class JwtCache {
  private readonly entries = new Map<string, { token: string; expiresAt: number }>();

  constructor(
    private readonly secret: string,
    private readonly ttlSeconds: number,
    private readonly maxEntries = 5000,
  ) {}

  get(key: string, claims: () => PostgrestClaimsInput): string {
    const now = Date.now();
    const hit = this.entries.get(key);
    // reuse while at least a third of the lifetime is left
    if (hit && hit.expiresAt - now > (this.ttlSeconds * 1000) / 3) return hit.token;
    const token = signPostgrestJwt(this.secret, claims(), this.ttlSeconds, now);
    this.entries.delete(key);
    this.entries.set(key, { token, expiresAt: now + this.ttlSeconds * 1000 });
    if (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    return token;
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }
}

export const sha256 = (value: string): string => crypto.createHash('sha256').update(value).digest('hex');
