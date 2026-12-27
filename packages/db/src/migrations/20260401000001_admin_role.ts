import type { Knex } from 'knex';

/**
 * Admins manage who has which role, but see no data themselves: `schaffe_admin` gets no grants at all, so PostgREST
 * answers 403 until the admin has granted themselves a role (`app_private.role_grants`, backend only, audited).
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    do $$
    begin
      if not exists (select from pg_roles where rolname = 'schaffe_admin') then create role schaffe_admin nologin; end if;
    end $$;
    grant schaffe_admin to schaffe_authenticator;

    alter table app_private.sessions drop constraint sessions_role_check;
    alter table app_private.sessions add constraint sessions_role_check
      check (role in ('schaffe_employee', 'schaffe_hr', 'schaffe_admin'));

    create table app_private.role_grants (
      id uuid primary key default gen_random_uuid(),
      email citext not null unique,
      role text not null check (role in ('schaffe_employee', 'schaffe_hr')),
      granted_by citext not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create trigger role_grants_set_updated_at before update on app_private.role_grants
      for each row execute function schaffe.set_updated_at();
    create trigger role_grants_audit after insert or update or delete on app_private.role_grants
      for each row execute function audit.log_change('id');
    revoke all on app_private.role_grants from public;
  `);
}

export async function down(knex: Knex): Promise<void> {
  // The role is cluster-wide and stays (see 20260101000001_foundation).
  await knex.raw(`
    drop table if exists app_private.role_grants;
    delete from app_private.sessions where role = 'schaffe_admin';
    alter table app_private.sessions drop constraint sessions_role_check;
    alter table app_private.sessions add constraint sessions_role_check check (role in ('schaffe_employee', 'schaffe_hr'));
  `);
}
