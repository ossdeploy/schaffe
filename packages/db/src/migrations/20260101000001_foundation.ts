import type { Knex } from 'knex';
import { authenticatorPassword } from '../env.js';

const sqlLiteral = (value: string): string => `'${value.replace(/'/g, "''")}'`;

/** Extensions, schemas, roles (cluster-wide, created idempotently), enums, helper functions. */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    create extension if not exists pgcrypto;
    create extension if not exists citext;
    create extension if not exists pg_trgm;
    create extension if not exists btree_gist;

    create schema if not exists schaffe;
    create schema if not exists api;
    create schema if not exists audit;
    create schema if not exists app_private;

    -- Roles are cluster-wide: never dropped by reset/rollback, only created if missing.
    do $$
    begin
      if not exists (select from pg_roles where rolname = 'schaffe_anon') then create role schaffe_anon nologin; end if;
      if not exists (select from pg_roles where rolname = 'schaffe_employee') then create role schaffe_employee nologin; end if;
      if not exists (select from pg_roles where rolname = 'schaffe_hr') then create role schaffe_hr nologin; end if;
      if not exists (select from pg_roles where rolname = 'schaffe_service') then create role schaffe_service nologin; end if;
      if not exists (select from pg_roles where rolname = 'schaffe_authenticator') then create role schaffe_authenticator login noinherit; end if;
    end $$;
  `);
  // Password from ../credentials/.env.local (SCHAFFE_AUTHENTICATOR_PASSWORD); re-applied on every migrate.
  await knex.raw(`alter role schaffe_authenticator with login noinherit password ${sqlLiteral(authenticatorPassword())}`);
  await knex.raw(String.raw`
    grant schaffe_anon, schaffe_employee, schaffe_hr, schaffe_service to schaffe_authenticator;

    revoke all on schema schaffe, api, audit, app_private from public;

    create type schaffe.worker_type as enum ('employee', 'contractor', 'intern', 'working_student');
    create type schaffe.org_unit_kind as enum ('company', 'division', 'department', 'team', 'chapter', 'guild', 'project');
    create type schaffe.org_edge_type as enum ('primary', 'secondary');
    create type schaffe.membership_role as enum ('member', 'lead', 'deputy');
    create type schaffe.reporting_line_type as enum ('solid', 'dotted');
    create type schaffe.attribute_value_type as enum ('text', 'number', 'date', 'boolean', 'enum');
    create type schaffe.person_status as enum ('preboarding', 'active', 'leaving', 'left');

    -- JWT claims of the current PostgREST request (null outside PostgREST).
    create function schaffe.jwt_claims() returns jsonb
      language sql stable
      as $$ select nullif(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;

    -- now(), except for direct (non-PostgREST) sessions that set schaffe.occurred_at, e.g. the mock seed
    -- backdating its history. PostgREST requests always get now().
    create function schaffe.effective_now() returns timestamptz
      language sql stable
      as $$
        select case
          when schaffe.jwt_claims() is null
            then coalesce(nullif(current_setting('schaffe.occurred_at', true), '')::timestamptz, now())
          else now()
        end
      $$;

    create function schaffe.set_updated_at() returns trigger
      language plpgsql
      as $$
      begin
        new.updated_at := schaffe.effective_now();
        return new;
      end $$;

    -- valid_from/valid_to (inclusive) contain current_date
    create function schaffe.is_current(valid_from date, valid_to date) returns boolean
      language sql stable
      as $$ select $1 <= current_date and ($2 is null or $2 >= current_date) $$;

    -- 0 = current, 1 = upcoming, 2 = past: order by this to pick "the" row of a person
    create function schaffe.validity_rank(valid_from date, valid_to date) returns int
      language sql stable
      as $$ select case when $1 <= current_date and ($2 is null or $2 >= current_date) then 0 when $1 > current_date then 1 else 2 end $$;

    create function schaffe.person_status(start_date date, end_date date) returns schaffe.person_status
      language sql stable
      as $$
        select case
          when $1 > current_date then 'preboarding'
          when $2 is not null and $2 < current_date then 'left'
          when $2 is not null and $2 <= current_date + 90 then 'leaving'
          else 'active'
        end::schaffe.person_status
      $$;
  `);
}

export async function down(knex: Knex): Promise<void> {
  // Extensions and roles are left in place (roles are cluster-wide).
  await knex.raw(`
    drop schema if exists api cascade;
    drop schema if exists app_private cascade;
    drop schema if exists audit cascade;
    drop schema if exists schaffe cascade;
  `);
}
