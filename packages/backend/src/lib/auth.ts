/**
 * Request authentication shared by /api/me, /api/rest/* and /mcp:
 *   1. `Authorization: Bearer <token>` — an access token of Schaffe (`schaffe_…`, lib/tokens.ts); else oidc mode: OIDC access token (issuer JWKS);
 *      mock mode: a valid PostgREST JWT signed with PGRST_JWT_SECRET (dev convenience, `pnpm local:jwt`).
 *      A present but invalid bearer is a 401 — there is no fallback to the cookie.
 *   2. Signed `schaffe_session` cookie → row in app_private.sessions.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { SchaffeRole } from '@schaffe/shared';
import type { Env } from '../env.js';
import { isHttps } from '../env.js';
import { JwtCache, sha256, verifyPostgrestJwt } from './jwt.js';
import type { OidcService } from './oidc.js';
import { effectiveRole, isAdmin, maySignIn, roleFromGroups } from './roles.js';
import type { Session, SessionStore } from './sessions.js';
import { TOKEN_PREFIX, type TokenStore } from './tokens.js';

export const OIDC_TX_COOKIE = 'schaffe_oidc';
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'schaffe';

export interface Principal {
  kind: 'session' | 'access_token' | 'oidc_bearer' | 'postgrest_bearer';
  /** key for the minted-JWT cache */
  cacheKey: string;
  sub: string;
  personId: string | null;
  email: string | null;
  name: string | null;
  /** effective role: groups plus role grant */
  role: SchaffeRole;
  /** may manage role grants (independent of `role`) */
  isAdmin: boolean;
  groups: string[];
  session?: Session;
  /** the HR user who looks at Schaffe as this person; nothing may be changed then */
  impersonator?: { sub: string; name: string | null; email: string | null; endsAt: Date };
  /** the access token used */
  tokenId?: string;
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
    readonly tokens: TokenStore,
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
    reply.setCookie(this.env.SESSION_COOKIE_NAME, token, this.cookieOptions(this.env.SESSION_MAX_AGE_HOURS * 3600));
  }

  clearSessionCookie(reply: FastifyReply): void {
    reply.clearCookie(this.env.SESSION_COOKIE_NAME, { path: '/', httpOnly: true, sameSite: 'lax', secure: isHttps(this.env) });
  }

  /** Unsigned session token from the cookie, or null. */
  sessionToken(request: FastifyRequest): string | null {
    const raw = request.cookies[this.env.SESSION_COOKIE_NAME];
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
    if (bearer?.startsWith(TOKEN_PREFIX)) return this.fromAccessToken(bearer, request.url);
    if (bearer) return this.fromBearer(bearer);
    const token = this.sessionToken(request);
    if (!token) return null;
    const session = await this.sessions.get(token);
    if (!session) return null;
    const admin = session.authMode === 'oidc' && isAdmin(session.groups, this.env);
    const real: Principal = {
      kind: 'session',
      cacheKey: `s:${session.id}`,
      sub: session.sub,
      personId: session.personId,
      email: session.email,
      name: session.name,
      role: effectiveRole(session.role, admin, await this.sessions.findGrant(session.email)),
      isAdmin: admin,
      groups: session.groups,
      session,
    };
    // ends by itself when HR rights are withdrawn
    if (!session.impersonation || real.role !== 'schaffe_hr') return real;
    const { personId, endsAt } = session.impersonation;
    const person = await this.sessions.findPerson(personId);
    if (!person) return real;
    return {
      kind: 'session',
      cacheKey: `s:${session.id}:${personId}`,
      sub: personId,
      personId,
      email: person.email,
      name: person.name,
      // never more than an employee, whoever it is
      role: 'schaffe_employee',
      isAdmin: false,
      groups: [],
      session,
      impersonator: { sub: actorSub(real), name: real.name, email: real.email, endsAt },
    };
  }

  private async fromAccessToken(value: string, url: string): Promise<Principal> {
    const t = await this.tokens.use(value);
    // same requirement as for a session: the mode must be the one the token was made in
    if (!t || t.authMode !== this.env.AUTH_MODE) throw new AuthError('invalid or expired access token');
    if (t.kind === 'mcp' && !/^\/mcp(?:[/?]|$)/.test(url)) throw new AuthError('this access token is only good for /mcp');
    const admin = t.authMode === 'oidc' && isAdmin(t.groups, this.env);
    return {
      kind: 'access_token',
      cacheKey: `t:${t.id}`,
      tokenId: t.id,
      sub: t.sub,
      personId: t.personId,
      email: t.email,
      name: t.name,
      role: effectiveRole(t.role, admin, await this.sessions.findGrant(t.email)),
      isAdmin: admin,
      groups: t.groups,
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
        isAdmin: false,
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
      if (!maySignIn(identity.groups, this.env)) throw new AuthError('not allowed to use this app');
      const admin = isAdmin(identity.groups, this.env);
      principal = {
        kind: 'oidc_bearer',
        cacheKey: key,
        sub: identity.sub,
        personId: await this.sessions.findPersonIdByEmail(identity.email),
        email: identity.email,
        name: identity.name,
        role: effectiveRole(roleFromGroups(identity.groups, this.env), admin, await this.sessions.findGrant(identity.email)),
        isAdmin: admin,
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

  /** Role grants changed: drop everything minted with the old roles (other replicas follow within the JWT lifetime). */
  clearCaches(): void {
    this.jwtCache.clear();
    this.bearerCache.clear();
  }

  /** PostgREST JWT for a principal (cached, POSTGREST_JWT_TTL_SECONDS lifetime). */
  postgrestToken(principal: Principal): string {
    if (principal.passthroughToken) return principal.passthroughToken;
    return this.jwtCache.get(principal.cacheKey, () => ({
      role: principal.role,
      sub: actorSub(principal),
      ...(principal.email ? { email: principal.email } : {}),
      ...(principal.name ? { name: principal.name } : {}),
      groups: principal.groups,
      ...(principal.impersonator ? { act: { sub: principal.impersonator.sub } } : {}),
    }));
  }
}

/** `sub` of the PostgREST JWT = actor in the change log. */
export const actorSub = (p: Pick<Principal, 'personId' | 'sub'>): string =>
  p.personId ?? (p.sub.startsWith('mock:') ? p.sub : `oidc:${p.sub}`);

function decodeExp(token: string): number | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as { exp?: unknown };
    return typeof payload.exp === 'number' ? payload.exp : null;
  } catch {
    return null;
  }
}
