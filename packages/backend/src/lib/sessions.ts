/**
 * Server-side sessions in `app_private.sessions` (see migration 20260101000005_app_private).
 * The cookie carries a random 256-bit token; the table stores only its SHA-256 (`id`), so a DB dump
 * does not leak usable sessions. Sliding idle expiry, capped by an absolute max age.
 */
import crypto from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import type { GrantableRole, RoleGrant, UserRole } from '@schaffe/shared';
import { sha256 } from './jwt.js';

export function createKnex(databaseUrl: string): Knex {
  return knexFactory({ client: 'pg', connection: databaseUrl, pool: { min: 0, max: 8 } });
}

export interface SessionUser {
  /** IdP subject (`oidc` mode) or `mock:<email>` (mock mode) */
  sub: string;
  personId: string | null;
  email: string | null;
  name: string | null;
  role: UserRole;
  groups: string[];
}

export interface Session extends SessionUser {
  /** sha256 of the cookie token = primary key */
  id: string;
  idToken: string | null;
  authMode: 'oidc' | 'mock';
  createdAt: Date;
  expiresAt: Date;
  /** HR looks at Schaffe as this person, while `endsAt` is ahead */
  impersonation: { personId: string; endsAt: Date } | null;
}

interface SessionRow {
  id: string;
  sub: string;
  person_id: string | null;
  email: string | null;
  name: string | null;
  role: UserRole;
  groups: string[];
  id_token: string | null;
  data: { authMode?: 'oidc' | 'mock' } | null;
  created_at: Date;
  updated_at: Date;
  expires_at: Date;
  impersonated_person_id: string | null;
  impersonation_ends_at: Date | null;
}

interface GrantRow {
  email: string;
  role: GrantableRole;
  granted_by: string;
  updated_at: Date;
}

const TABLE = 'app_private.sessions';
const GRANTS = 'app_private.role_grants';
/** Do not write the sliding expiry on every request, only when it moved by at least this much. */
const TOUCH_INTERVAL_MS = 60_000;
const IMPERSONATION_MINUTES = 30;

export class SessionStore {
  constructor(
    private readonly db: Knex,
    private readonly idleTtlMs: number,
    private readonly maxAgeMs: number,
  ) {}

  /** Person for an e-mail (`lower(email) = people.email`, people.email is citext). */
  async findPersonIdByEmail(email: string | null | undefined): Promise<string | null> {
    if (!email) return null;
    const row = await this.db('schaffe.people').select('id').whereRaw('email = lower(?)::citext', [email]).first<{ id: string } | undefined>();
    return row?.id ?? null;
  }

  async listGrants(): Promise<RoleGrant[]> {
    return (await this.db<GrantRow>(GRANTS).orderBy('email')).map(toGrant);
  }

  async findGrant(email: string | null | undefined): Promise<RoleGrant | null> {
    if (!email) return null;
    const row = await this.db<GrantRow>(GRANTS).where({ email }).first();
    return row ? toGrant(row) : null;
  }

  /** Sets (or, with `role: null`, removes) the grant of an e-mail address; the change log names the actor. */
  async setGrant(email: string, role: GrantableRole | null, actor: { sub: string; email: string }): Promise<boolean> {
    return this.db.transaction(async (trx) => {
      await setActor(trx, actor);
      if (!role) return (await trx(GRANTS).where({ email }).delete()) > 0;
      await trx(GRANTS).insert({ email, role, granted_by: actor.email }).onConflict('email').merge(['role', 'granted_by']);
      return true;
    });
  }

  /** Creates a session and returns the opaque cookie token. */
  async create(user: SessionUser, opts: { idToken?: string | null; authMode: 'oidc' | 'mock' }): Promise<{ token: string; session: Session }> {
    const token = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();
    const expiresAt = new Date(Math.min(now + this.idleTtlMs, now + this.maxAgeMs));
    const [row] = await this.db<SessionRow>(TABLE)
      .insert({
        id: sha256(token),
        sub: user.sub,
        person_id: user.personId,
        email: user.email,
        name: user.name,
        role: user.role,
        groups: user.groups,
        id_token: opts.idToken ?? null,
        data: { authMode: opts.authMode },
        expires_at: expiresAt,
      })
      .returning('*');
    return { token, session: toSession(row as SessionRow) };
  }

  /** Looks up a live session by cookie token and slides its expiry. */
  async get(token: string): Promise<Session | null> {
    const id = sha256(token);
    const row = await this.db<SessionRow>(TABLE).where({ id }).andWhere('expires_at', '>', this.db.fn.now()).first();
    if (!row) return null;
    const now = Date.now();
    const absoluteEnd = row.created_at.getTime() + this.maxAgeMs;
    const next = Math.min(now + this.idleTtlMs, absoluteEnd);
    if (next - row.expires_at.getTime() >= TOUCH_INTERVAL_MS) {
      await this.db(TABLE).where({ id }).update({ expires_at: new Date(next) });
      row.expires_at = new Date(next);
    }
    return toSession(row);
  }

  async findPerson(id: string): Promise<{ email: string; name: string } | null> {
    return (await this.db('schaffe.people').where({ id }).first({ email: 'email', name: 'display_name' })) ?? null;
  }

  /** False if there is no such person or they have left. The change log names the actor. */
  async startImpersonation(sessionId: string, personId: string, actor: { sub: string; email: string | null }): Promise<boolean> {
    return this.db.transaction(async (trx) => {
      const person = await trx('schaffe.people').where({ id: personId }).whereRaw('(end_date is null or end_date >= current_date)').first('id');
      if (!person) return false;
      const endsAt = new Date(Date.now() + IMPERSONATION_MINUTES * 60_000);
      await setActor(trx, actor);
      await trx('schaffe.impersonations').insert({ person_id: personId, ends_at: endsAt });
      await trx(TABLE).where({ id: sessionId }).update({ impersonated_person_id: personId, impersonation_ends_at: endsAt });
      return true;
    });
  }

  async stopImpersonation(session: Session, actor: { sub: string; email: string | null }): Promise<void> {
    await this.db.transaction(async (trx) => {
      await setActor(trx, actor);
      // both rows got the same end when it started
      const { personId, endsAt } = session.impersonation!;
      await trx('schaffe.impersonations').where({ person_id: personId, ends_at: endsAt }).whereNull('stopped_at').update({ stopped_at: trx.fn.now() });
      await trx(TABLE).where({ id: session.id }).update({ impersonated_person_id: null, impersonation_ends_at: null });
    });
  }

  async delete(sessionId: string): Promise<void> {
    await this.db(TABLE).where({ id: sessionId }).delete();
  }

  async deleteByToken(token: string): Promise<string> {
    const id = sha256(token);
    await this.delete(id);
    return id;
  }

  /** Removes expired rows; returns the number of deleted sessions. */
  async cleanupExpired(): Promise<number> {
    return this.db(TABLE).where('expires_at', '<=', this.db.fn.now()).delete();
  }
}

/** Who stands in the change log for the rest of the transaction. */
const setActor = (trx: Knex.Transaction, actor: { sub: string; email: string | null }) =>
  trx.raw(`select set_config('schaffe.actor', ?, true), set_config('schaffe.actor_email', ?, true)`, [actor.sub, actor.email ?? '']);

const toGrant = (r: GrantRow): RoleGrant => ({ email: r.email, role: r.role, grantedBy: r.granted_by, updatedAt: r.updated_at.toISOString() });

function toSession(row: SessionRow): Session {
  return {
    id: row.id,
    sub: row.sub,
    personId: row.person_id,
    email: row.email,
    name: row.name,
    role: row.role,
    groups: row.groups ?? [],
    idToken: row.id_token,
    authMode: row.data?.authMode ?? 'oidc',
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    impersonation:
      row.impersonated_person_id && row.impersonation_ends_at && row.impersonation_ends_at.getTime() > Date.now()
        ? { personId: row.impersonated_person_id, endsAt: row.impersonation_ends_at }
        : null,
  };
}
