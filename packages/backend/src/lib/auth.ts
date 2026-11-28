/**
 * Request authentication shared by /api/me, /api/rest/* and /mcp:
 *   1. `Authorization: Bearer <token>` — oidc mode: OIDC access token (issuer JWKS);
 *      mock mode: a valid PostgREST JWT signed with PGRST_JWT_SECRET (dev convenience, `pnpm local:jwt`).
 *      A present but invalid bearer is a 401 — there is no fallback to the cookie.
 *   2. Signed `kollege_session` cookie → row in app_private.sessions.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { KollegeRole } from '@kollege/shared';
import type { Env } from '../env.js';
import { isHttps } from '../env.js';
import { JwtCache, sha256, verifyPostgrestJwt } from './jwt.js';
import type { OidcService } from './oidc.js';
import { roleFromGroups } from './roles.js';
import type { Session, SessionStore } from './sessions.js';

export const SESSION_COOKIE = 'kollege_session';
export const OIDC_TX_COOKIE = 'kollege_oidc';
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'kollege';

export interface Principal {
  kind: 'session' | 'oidc_bearer' | 'postgrest_bearer';
  /** key for the minted-JWT cache */
  cacheKey: string;
  sub: string;
  personId: string | null;
  email: string | null;
  name: string | null;
  role: KollegeRole;
  groups: string[];
  session?: Session;
  /** mock-mode bearer: forwarded to PostgREST unchanged */
  passthroughToken?: string;
}

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

const uuid = z.uuid();

export class Authenticator {
  readonly jwtCache: JwtCache;
  private readonly bearerCache = new Map<string, { principal: Principal; until: number }>();

  constructor(
    private readonly env: Env,
    readonly sessions: SessionStore,
    private readonly oidc: OidcService | null,
  ) {
    this.jwtCache = new JwtCache(env.PGRST_JWT_SECRET, env.POSTGREST_JWT_TTL_SECONDS);
  }

  cookieOptions(maxAgeSeconds?: number) {
    return {
      path: '/',
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: isHttps(this.env),
      signed: true,
      ...(maxAgeSeconds !== undefined ? { maxAge: maxAgeSeconds } : {}),
    };
  }

  setSessionCookie(reply: FastifyReply, token: string): void {
    reply.setCookie(SESSION_COOKIE, token, this.cookieOptions(this.env.SESSION_MAX_AGE_HOURS * 3600));
  }

  clearSessionCookie(reply: FastifyReply): void {
    reply.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'lax', secure: isHttps(this.env) });
  }

  /** Unsigned session token from the cookie, or null. */
  sessionToken(request: FastifyRequest): string | null {
    const raw = request.cookies[SESSION_COOKIE];
    if (!raw) return null;
    const unsigned = request.unsignCookie(raw);
    return unsigned.valid && unsigned.value ? unsigned.value : null;
  }

  static bearerToken(request: FastifyRequest): string | null {
    const header = request.headers.authorization;
    if (!header) return null;
    const m = /^Bearer\s+(\S+)\s*$/i.exec(header);
    return m?.[1] ?? null;
  }

  /** Returns the principal, null when unauthenticated; throws AuthError for an invalid bearer. */
  async authenticate(request: FastifyRequest): Promise<Principal | null> {
    const bearer = Authenticator.bearerToken(request);
    if (bearer) return this.fromBearer(bearer);
    const token = this.sessionToken(request);
    if (!token) return null;
    const session = await this.sessions.get(token);
    if (!session) return null;
    return {
      kind: 'session',
      cacheKey: `s:${session.id}`,
      sub: session.sub,
      personId: session.personId,
      email: session.email,
      name: session.name,
      role: session.role,
      groups: session.groups,
      session,
    };
  }

  private async fromBearer(token: string): Promise<Principal> {
    const key = `b:${sha256(token)}`;
    const cached = this.bearerCache.get(key);
    if (cached && cached.until > Date.now()) return cached.principal;
    this.bearerCache.delete(key);

    let principal: Principal;
    let until: number;
    if (this.env.AUTH_MODE === 'mock') {
      const claims = verifyPostgrestJwt(this.env.PGRST_JWT_SECRET, token);
      if (!claims) throw new AuthError('invalid bearer token (mock mode expects a PostgREST JWT signed with PGRST_JWT_SECRET)');
      principal = {
        kind: 'postgrest_bearer',
        cacheKey: key,
        sub: claims.sub,
        personId: uuid.safeParse(claims.sub).success ? claims.sub : null,
        email: claims.email ?? null,
        name: claims.name ?? null,
        role: claims.role,
        groups: claims.groups,
        passthroughToken: token,
      };
      until = claims.exp * 1000;
    } else {
      if (!this.oidc) throw new AuthError('OIDC is not configured');
      let identity;
      try {
        identity = await this.oidc.verifyAccessToken(token);
      } catch {
        throw new AuthError('invalid bearer token');
      }
      principal = {
        kind: 'oidc_bearer',
        cacheKey: key,
        sub: identity.sub,
        personId: await this.sessions.findPersonIdByEmail(identity.email),
        email: identity.email,
        name: identity.name,
        role: roleFromGroups(identity.groups, this.env.OIDC_GROUP_HR),
        groups: identity.groups,
      };
      const exp = decodeExp(token);
      until = Math.min(exp ? exp * 1000 : Date.now(), Date.now() + 60_000);
    }
    this.bearerCache.set(key, { principal, until });
    if (this.bearerCache.size > 5000) {
      const oldest = this.bearerCache.keys().next().value;
      if (oldest !== undefined) this.bearerCache.delete(oldest);
    }
    return principal;
  }

  /** PostgREST JWT for a principal (cached, POSTGREST_JWT_TTL_SECONDS lifetime). */
  postgrestToken(principal: Principal): string {
    if (principal.passthroughToken) return principal.passthroughToken;
    return this.jwtCache.get(principal.cacheKey, () => ({
      role: principal.role,
      sub: principal.personId ?? (principal.sub.startsWith('mock:') ? principal.sub : `oidc:${principal.sub}`),
      ...(principal.email ? { email: principal.email } : {}),
      ...(principal.name ? { name: principal.name } : {}),
      groups: principal.groups,
    }));
  }
}

function decodeExp(token: string): number | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as { exp?: unknown };
    return typeof payload.exp === 'number' ? payload.exp : null;
  } catch {
    return null;
  }
}
