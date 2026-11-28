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

    create schema if not exists kollege;
    create schema if not exists api;
    create schema if not exists audit;
    create schema if not exists app_private;

    -- Roles are cluster-wide: never dropped by reset/rollback, only created if missing.
    do $$
    begin
      if not exists (select from pg_roles where rolname = 'kollege_anon') then create role kollege_anon nologin; end if;
      if not exists (select from pg_roles where rolname = 'kollege_employee') then create role kollege_employee nologin; end if;
      if not exists (select from pg_roles where rolname = 'kollege_hr') then create role kollege_hr nologin; end if;
      if not exists (select from pg_roles where rolname = 'kollege_service') then create role kollege_service nologin; end if;
      if not exists (select from pg_roles where rolname = 'kollege_authenticator') then create role kollege_authenticator login noinherit; end if;
    end $$;
  `);
  // Password from ../credentials/.env.local (KOLLEGE_AUTHENTICATOR_PASSWORD); re-applied on every migrate.
  await knex.raw(`alter role kollege_authenticator with login noinherit password ${sqlLiteral(authenticatorPassword())}`);
  await knex.raw(String.raw`
    grant kollege_anon, kollege_employee, kollege_hr, kollege_service to kollege_authenticator;

    revoke all on schema kollege, api, audit, app_private from public;

    create type kollege.worker_type as enum ('employee', 'contractor', 'intern', 'working_student');
    create type kollege.org_unit_kind as enum ('company', 'division', 'department', 'team', 'chapter', 'guild', 'project');
    create type kollege.org_edge_type as enum ('primary', 'secondary');
    create type kollege.membership_role as enum ('member', 'lead', 'deputy');
    create type kollege.reporting_line_type as enum ('solid', 'dotted');
    create type kollege.attribute_value_type as enum ('text', 'number', 'date', 'boolean', 'enum');
    create type kollege.person_status as enum ('preboarding', 'active', 'leaving', 'left');

    -- JWT claims of the current PostgREST request (null outside PostgREST).
    create function kollege.jwt_claims() returns jsonb
      language sql stable
      as $$ select nullif(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;

    -- now(), except for direct (non-PostgREST) sessions that set kollege.occurred_at, e.g. the mock seed
    -- backdating its history. PostgREST requests always get now().
    create function kollege.effective_now() returns timestamptz
      language sql stable
      as $$
        select case
          when kollege.jwt_claims() is null
            then coalesce(nullif(current_setting('kollege.occurred_at', true), '')::timestamptz, now())
          else now()
        end
      $$;

    create function kollege.set_updated_at() returns trigger
      language plpgsql
      as $$
      begin
        new.updated_at := kollege.effective_now();
        return new;
      end $$;

    -- valid_from/valid_to (inclusive) contain current_date
    create function kollege.is_current(valid_from date, valid_to date) returns boolean
      language sql stable
      as $$ select $1 <= current_date and ($2 is null or $2 >= current_date) $$;

    -- 0 = current, 1 = upcoming, 2 = past: order by this to pick "the" row of a person
    create function kollege.validity_rank(valid_from date, valid_to date) returns int
      language sql stable
      as $$ select case when $1 <= current_date and ($2 is null or $2 >= current_date) then 0 when $1 > current_date then 1 else 2 end $$;

    create function kollege.person_status(start_date date, end_date date) returns kollege.person_status
      language sql stable
      as $$
        select case
          when $1 > current_date then 'preboarding'
          when $2 is not null and $2 < current_date then 'left'
          when $2 is not null and $2 <= current_date + 90 then 'leaving'
          else 'active'
        end::kollege.person_status
      $$;
  `);
}

export async function down(knex: Knex): Promise<void> {
  // Extensions and roles are left in place (roles are cluster-wide).
  await knex.raw(`
    drop schema if exists api cascade;
    drop schema if exists app_private cascade;
    drop schema if exists audit cascade;
    drop schema if exists kollege cascade;
  `);
}
