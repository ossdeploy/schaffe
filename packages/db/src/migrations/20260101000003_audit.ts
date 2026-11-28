import type { Knex } from 'knex';
import { SCHAFFE_TABLES } from './20260101000002_tables.js';

/** Row id column per table (default `id`); org_unit_edges has a composite PK → log the child. */
const ROW_ID_COLUMN: Partial<Record<(typeof SCHAFFE_TABLES)[number], string>> = { org_unit_edges: 'child_id' };

/** Append-only change log + one generic trigger on every schaffe table. */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    create table audit.change_log (
      id bigserial primary key,
      occurred_at timestamptz not null default now(),
      txid bigint not null default txid_current(),
      actor_sub text,
      actor_email text,
      table_name text not null,
      row_id uuid,
      operation text not null check (operation in ('INSERT', 'UPDATE', 'DELETE')),
      old_data jsonb,
      new_data jsonb,
      changed_fields text[],
      subject_person_id uuid,
      subject_org_unit_id uuid
    );
    create index change_log_occurred_at on audit.change_log (occurred_at desc);
    create index change_log_row on audit.change_log (table_name, row_id);
    create index change_log_subject_person on audit.change_log (subject_person_id, occurred_at desc);
    create index change_log_subject_org_unit on audit.change_log (subject_org_unit_id, occurred_at desc);
    create index change_log_actor on audit.change_log (actor_sub);

    -- Generic AFTER trigger. Actor: JWT claims of the PostgREST request (sub/email), falling back to the
    -- session settings schaffe.actor / schaffe.actor_email (direct DB sessions, e.g. the mock seed).
    -- TG_ARGV[0] = name of the row id column (default 'id').
    create function audit.log_change() returns trigger
      language plpgsql security definer set search_path = pg_catalog
      as $$
      declare
        claims jsonb := schaffe.jwt_claims();
        v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
        v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
        v_row jsonb := coalesce(v_new, v_old);
        v_id_col text := coalesce(tg_argv[0], 'id');
        v_changed text[];
      begin
        if tg_op = 'UPDATE' then
          select array_agg(n.key order by n.key) into v_changed
          from jsonb_each(v_new) n
          where n.key <> 'updated_at' and n.value is distinct from (v_old -> n.key);
          if v_changed is null then
            return null; -- nothing but updated_at changed
          end if;
        end if;

        insert into audit.change_log (
          occurred_at, actor_sub, actor_email, table_name, row_id, operation,
          old_data, new_data, changed_fields, subject_person_id, subject_org_unit_id
        ) values (
          schaffe.effective_now(),
          coalesce(
            claims ->> 'sub',
            nullif(current_setting('schaffe.actor', true), ''),
            case when claims ->> 'role' is not null then 'role:' || (claims ->> 'role') end,
            'db:' || session_user
          ),
          coalesce(claims ->> 'email', nullif(current_setting('schaffe.actor_email', true), '')),
          tg_table_name,
          (v_row ->> v_id_col)::uuid,
          tg_op,
          v_old,
          v_new,
          v_changed,
          case when tg_table_name = 'people' then (v_row ->> 'id')::uuid else (v_row ->> 'person_id')::uuid end,
          case tg_table_name
            when 'org_units' then (v_row ->> 'id')::uuid
            when 'org_unit_edges' then (v_row ->> 'child_id')::uuid
            else (v_row ->> 'org_unit_id')::uuid
          end
        );
        return null;
      end $$;

    create function audit.prevent_mutation() returns trigger
      language plpgsql
      as $$
      begin
        raise exception 'audit.change_log is append-only' using errcode = '42501';
      end $$;
    create trigger change_log_append_only before update or delete on audit.change_log
      for each row execute function audit.prevent_mutation();
    create trigger change_log_no_truncate before truncate on audit.change_log
      for each statement execute function audit.prevent_mutation();

    revoke all on audit.change_log from public;
    revoke all on sequence audit.change_log_id_seq from public;
    grant usage on schema audit to schaffe_employee, schaffe_hr, schaffe_service;
    grant select on audit.change_log to schaffe_employee, schaffe_hr, schaffe_service;
  `);

  for (const table of SCHAFFE_TABLES) {
    const idColumn = ROW_ID_COLUMN[table] ?? 'id';
    await knex.raw(`
      create trigger ${table}_audit after insert or update or delete on schaffe.${table}
        for each row execute function audit.log_change('${idColumn}');
    `);
  }
}

export async function down(knex: Knex): Promise<void> {
  for (const table of SCHAFFE_TABLES) {
    await knex.raw(`drop trigger if exists ${table}_audit on schaffe.${table}`);
  }
  await knex.raw(`
    drop table if exists audit.change_log;
    drop function if exists audit.log_change(), audit.prevent_mutation();
  `);
}
