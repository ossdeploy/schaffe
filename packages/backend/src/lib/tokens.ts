/**
 * Access tokens (`app_private.access_tokens`) and the sign-ins of the command line and of AI assistants that wait for a click in the
 * browser (`app_private.auth_requests`). Only hashes are stored.
 */
import crypto from 'node:crypto';
import type { Knex } from 'knex';
import { sha256 } from './jwt.js';
import type { SessionUser } from './sessions.js';

export const TOKEN_PREFIX = 'schaffe_';
export const DEFAULT_TOKEN_DAYS = 90;
/** Without vowels and lookalikes, so that a code is no word and can be typed. */
const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';

export type TokenKind = 'personal' | 'cli' | 'mcp';
export type TokenUser = SessionUser & { authMode: 'oidc' | 'mock' };

export interface AccessToken extends TokenUser {
  id: string;
  kind: TokenKind;
  label: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date;
}

interface TokenRow {
  id: string;
  token_hash: string;
  kind: TokenKind;
  label: string;
  sub: string;
  person_id: string | null;
  email: string | null;
  name: string | null;
  role: TokenUser['role'];
  groups: string[];
  auth_mode: 'oidc' | 'mock';
  created_at: Date;
  last_used_at: Date | null;
  expires_at: Date;
}

export interface AuthRequest {
  code: string;
  kind: 'cli' | 'mcp';
  label: string;
  secret_hash: string | null;
  client_id: string | null;
  redirect_uri: string | null;
  state: string | null;
  code_challenge: string | null;
  status: 'pending' | 'approved' | 'denied';
  approved_by: TokenUser | null;
  expires_at: Date;
}

const TOKENS = 'app_private.access_tokens';
const REQUESTS = 'app_private.auth_requests';
const secret = () => crypto.randomBytes(32).toString('base64url');
const userColumns = (u: TokenUser) => ({ sub: u.sub, person_id: u.personId, email: u.email, name: u.name, role: u.role, groups: u.groups, auth_mode: u.authMode });

export class TokenStore {
  constructor(private readonly db: Knex) {}

  /** The token itself is returned once and never again. */
  async create(user: TokenUser, kind: TokenKind, label: string, days = DEFAULT_TOKEN_DAYS): Promise<{ token: string; row: AccessToken }> {
    const token = `${TOKEN_PREFIX}${secret()}`;
    const [row] = await this.db<TokenRow>(TOKENS)
      .insert({ ...userColumns(user), kind, label, token_hash: sha256(token), expires_at: new Date(Date.now() + days * 86_400_000) })
      .returning('*');
    return { token, row: toToken(row as TokenRow) };
  }

  /** A live token of somebody who still works here; notes the use at most once a minute. */
  async use(token: string): Promise<AccessToken | null> {
    const row = await this.db<TokenRow>(TOKENS)
      .where({ token_hash: sha256(token) })
      .andWhere('expires_at', '>', this.db.fn.now())
      .whereRaw('not exists (select from schaffe.people p where p.id = person_id and p.end_date < current_date)')
      .first();
    if (!row) return null;
    if (!row.last_used_at || Date.now() - row.last_used_at.getTime() > 60_000) await this.db(TOKENS).where({ id: row.id }).update({ last_used_at: this.db.fn.now() });
    return toToken(row);
  }

  async list(sub: string): Promise<AccessToken[]> {
    return (await this.db<TokenRow>(TOKENS).where({ sub }).andWhere('expires_at', '>', this.db.fn.now()).orderBy('created_at', 'desc')).map(toToken);
  }

  async revoke(sub: string, id: string): Promise<boolean> {
    return (await this.db(TOKENS).where({ sub, id }).delete()) > 0;
  }

  /** At each sign-in: tokens get the groups the identity provider reports now. */
  async refreshUser(user: TokenUser): Promise<void> {
    await this.db(TOKENS).where({ sub: user.sub }).update(userColumns(user));
  }

  async revokeAll(sub: string): Promise<void> {
    await this.db(TOKENS).where({ sub }).delete();
  }

  async cleanupExpired(): Promise<void> {
    await this.db(TOKENS).where('expires_at', '<=', this.db.fn.now()).delete();
    await this.db(REQUESTS).where('expires_at', '<=', this.db.fn.now()).delete();
  }

  // shortcut: nothing limits how many requests strangers start; rows are small and live 10 minutes, add a rate limit if a proxy has none
  /** Sign-in of the command line: the person sees `code`, the command line keeps `deviceCode`. */
  async startDevice(label: string): Promise<{ code: string; deviceCode: string }> {
    const deviceCode = secret();
    const letters = Array.from({ length: 8 }, () => CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)]).join('');
    const code = `${letters.slice(0, 4)}-${letters.slice(4)}`;
    await this.db(REQUESTS).insert({ code, kind: 'cli', label, secret_hash: sha256(deviceCode) });
    return { code, deviceCode };
  }

  async startAuthorization(r: Pick<AuthRequest, 'label' | 'client_id' | 'redirect_uri' | 'state' | 'code_challenge'>): Promise<string> {
    const code = secret();
    await this.db(REQUESTS).insert({ ...r, code, kind: 'mcp' });
    return code;
  }

  private live() {
    return this.db<AuthRequest>(REQUESTS).where('expires_at', '>', this.db.fn.now());
  }

  async pending(code: string): Promise<AuthRequest | null> {
    return (await this.live().andWhere({ code, status: 'pending' }).first()) ?? null;
  }

  /** Answers a pending request, once. For an assistant it returns the authorization code, good for one minute. */
  async decide(code: string, user: TokenUser | null): Promise<{ request: AuthRequest; authorizationCode: string | null } | null> {
    const request = await this.pending(code);
    if (!request) return null;
    const authorizationCode = user && request.kind === 'mcp' ? secret() : null;
    const changed = await this.live()
      .andWhere({ code, status: 'pending' })
      .update({
        status: user ? 'approved' : 'denied',
        approved_by: user ? (JSON.stringify(user) as never) : null,
        ...(authorizationCode ? { secret_hash: sha256(authorizationCode), expires_at: new Date(Date.now() + 60_000) } : {}),
      });
    return changed ? { request, authorizationCode } : null;
  }

  async bySecret(kind: AuthRequest['kind'], value: string): Promise<AuthRequest | null> {
    return (await this.live().andWhere({ kind, secret_hash: sha256(value) }).first()) ?? null;
  }

  /** Takes an answered request away; only one caller gets true. */
  async consume(code: string): Promise<boolean> {
    return (await this.db(REQUESTS).where({ code }).delete()) > 0;
  }
}

const toToken = (r: TokenRow): AccessToken => ({
  id: r.id,
  kind: r.kind,
  label: r.label,
  sub: r.sub,
  personId: r.person_id,
  email: r.email,
  name: r.name,
  role: r.role,
  groups: r.groups,
  authMode: r.auth_mode,
  createdAt: r.created_at,
  lastUsedAt: r.last_used_at,
  expiresAt: r.expires_at,
});
