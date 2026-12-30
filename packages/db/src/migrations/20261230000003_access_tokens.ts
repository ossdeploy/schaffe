import type { Knex } from 'knex';

/**
 * Access tokens for the API, the command line and AI assistants, and the sign-ins of the last two that wait for a click in the
 * browser. Backend only. Tokens and codes are stored as SHA-256; the columns about the user are renewed at each of their sign-ins.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    create table app_private.access_tokens (
      id uuid primary key default gen_random_uuid(),
      token_hash text not null unique,
      kind text not null check (kind in ('personal', 'cli', 'mcp')),
      label text not null,
      sub text not null,
      person_id uuid references schaffe.people (id) on delete cascade,
      email text,
      name text,
      role text not null check (role in ('schaffe_employee', 'schaffe_hr', 'schaffe_admin')),
      groups text[] not null default '{}',
      auth_mode text not null check (auth_mode in ('oidc', 'mock')),
      created_at timestamptz not null default now(),
      last_used_at timestamptz,
      expires_at timestamptz not null
    );
    create index access_tokens_sub on app_private.access_tokens (sub);
    create index access_tokens_person_id on app_private.access_tokens (person_id);

    create table app_private.auth_requests (
      code text primary key,
      kind text not null check (kind in ('cli', 'mcp')),
      label text not null,
      secret_hash text unique,
      client_id text,
      redirect_uri text,
      state text,
      code_challenge text,
      status text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
      approved_by jsonb,
      expires_at timestamptz not null default now() + interval '10 minutes',
      constraint auth_requests_mcp check (kind = 'cli' or (client_id is not null and redirect_uri is not null and code_challenge is not null))
    );
    comment on column app_private.auth_requests.code is 'What the browser shows or carries. Worth nothing without the secret of the client.';
    revoke all on app_private.access_tokens, app_private.auth_requests from public;
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw('drop table if exists app_private.auth_requests, app_private.access_tokens');
}
