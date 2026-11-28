import type { Knex } from 'knex';

/** Backend-only tables (schema app_private) — never granted to the PostgREST roles. */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    create table app_private.sessions (
      id text primary key,
      sub text not null,
      person_id uuid references kollege.people (id) on delete set null,
      email text,
      name text,
      role text not null check (role in ('kollege_employee', 'kollege_hr')),
      groups text[] not null default '{}',
      id_token text,
      data jsonb not null default '{}',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      expires_at timestamptz not null
    );
    create index sessions_expires_at on app_private.sessions (expires_at);
    create index sessions_sub on app_private.sessions (sub);
    create trigger sessions_set_updated_at before update on app_private.sessions
      for each row execute function kollege.set_updated_at();
    revoke all on app_private.sessions from public;
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`drop table if exists app_private.sessions`);
}
