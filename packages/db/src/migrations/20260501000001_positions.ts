import type { Knex } from 'knex';

/**
 * Milestone 4 — open positions (docs/00_implementation_plan.md §12).
 *
 * Open positions are visible to everyone; all others to HR, the hiring manager and the leads of the unit or a unit
 * above. Leads propose drafts; only HR opens a position and publishes it on job boards.
 */

// uncorrelated sub-selects: computed once per query (see the goals migration)
const LEADS_UNIT = `(org_unit_id in (select schaffe.my_led_unit_ids()) or org_unit_id in (select schaffe.my_led_subunit_ids()))`;
const LEAD_DRAFT = `(status = 'draft' and boards = '{}' and ${LEADS_UNIT})`;

/** Goal rule as of the goals migration, plus: position rows only while the position is visible, plus the rule of a later migration. */
export const changeLogPolicies = (withPositions: boolean, laterRule = '') => {
  const visible = `(table_name not like 'goal%' or schaffe.change_log_goal_id(table_name, row_id, old_data, new_data) in (select g.id from schaffe.goals g))
        ${withPositions ? `and (table_name <> 'positions' or row_id in (select p.id from schaffe.positions p))` : ''} ${laterRule}`;
  return String.raw`
    alter policy change_log_read on audit.change_log
      using (actor_sub = schaffe.current_person_id()::text or (table_name not like 'growth\_talk%' and ${visible}));
    alter policy change_log_hr_read on audit.change_log
      using (actor_sub = schaffe.current_person_id()::text or (table_name <> 'growth_talk_private_notes' and ${visible}));
  `;
};

export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    create type schaffe.position_status as enum ('draft', 'open', 'on_hold', 'filled', 'cancelled');
    create type schaffe.job_board as enum ('linkedin', 'stepstone', 'indeed');

    create table schaffe.positions (
      id uuid primary key default gen_random_uuid(),
      title text not null check (btrim(title) <> ''),
      org_unit_id uuid not null references schaffe.org_units (id) on delete cascade,
      hiring_manager_id uuid references schaffe.people (id) on delete set null,
      worker_type schaffe.worker_type not null default 'employee',
      location text,
      country_code char(2) check (country_code ~ '^[A-Z]{2}$'),
      description text,
      target_start_date date,
      status schaffe.position_status not null default 'draft',
      opened_on date,
      filled_by_person_id uuid references schaffe.people (id) on delete set null,
      job_url text check (job_url ~ '^https://[^[:space:]]+$'),
      contact_email text check (contact_email ~ '^[^@[:space:]]+@[^@[:space:]]+$'),
      boards schaffe.job_board[] not null default '{}',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint positions_filled_by check (filled_by_person_id is null or status = 'filled'),
      -- what LinkedIn and Indeed require of every job
      constraint positions_publishable check (boards = '{}' or (
        char_length(btrim(coalesce(description, ''))) >= 100 and job_url is not null and contact_email is not null
        and btrim(coalesce(location, '')) <> '' and country_code is not null))
    );
    create index positions_org_unit on schaffe.positions (org_unit_id);
    create index positions_status on schaffe.positions (status);

    create function schaffe.positions_opened_on() returns trigger
      language plpgsql
      set search_path = pg_catalog
      as $$
      begin
        new.opened_on := case when tg_op = 'UPDATE' then old.opened_on end;
        if new.status = 'open' and new.opened_on is null then
          new.opened_on := schaffe.effective_now()::date;
        end if;
        return new;
      end $$;
    create trigger positions_opened_on before insert or update on schaffe.positions
      for each row execute function schaffe.positions_opened_on();
    create trigger positions_set_updated_at before update on schaffe.positions
      for each row execute function schaffe.set_updated_at();
    create trigger positions_audit after insert or update or delete on schaffe.positions
      for each row execute function audit.log_change('id');

    alter table schaffe.positions enable row level security;
    create policy positions_read on schaffe.positions for select to schaffe_employee, schaffe_service
      using (status = 'open' or hiring_manager_id = (select schaffe.current_person_id()) or ${LEADS_UNIT});
    create policy positions_lead_insert on schaffe.positions for insert to schaffe_employee with check (${LEAD_DRAFT});
    create policy positions_lead_update on schaffe.positions for update to schaffe_employee using (${LEAD_DRAFT}) with check (${LEAD_DRAFT});
    create policy positions_lead_delete on schaffe.positions for delete to schaffe_employee using (${LEAD_DRAFT});
    create policy positions_hr on schaffe.positions for all to schaffe_hr using (true) with check (true);

    create view api.positions with (security_invoker = true) as
    select
      p.id, p.title, p.org_unit_id, p.hiring_manager_id, p.worker_type, p.location, p.country_code, p.description,
      p.target_start_date, p.status, p.opened_on, p.filled_by_person_id, p.job_url, p.contact_email, p.boards, p.created_at, p.updated_at,
      (select u.name from schaffe.org_units u where u.id = p.org_unit_id) as org_unit_name,
      (select u.code from schaffe.org_units u where u.id = p.org_unit_id) as org_unit_code,
      (select m.display_name from schaffe.people m where m.id = p.hiring_manager_id) as hiring_manager_name,
      (select f.display_name from schaffe.people f where f.id = p.filled_by_person_id) as filled_by_name,
      schaffe.request_role() = 'schaffe_hr' or (schaffe.request_role() = 'schaffe_employee' and ${LEAD_DRAFT}) as can_edit
    from schaffe.positions p; -- single table + scalar subqueries → auto-updatable
    comment on view api.positions is 'Open positions (HR, unit leads and the hiring manager also see drafts and closed ones).';

    grant select on schaffe.positions, api.positions to schaffe_employee, schaffe_hr, schaffe_service;
    grant insert, update, delete on schaffe.positions, api.positions to schaffe_employee, schaffe_hr;
    grant usage on type schaffe.position_status, schaffe.job_board to schaffe_employee, schaffe_hr, schaffe_service;

    ${changeLogPolicies(true)}
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    ${changeLogPolicies(false)}
    drop view if exists api.positions;
    drop table if exists schaffe.positions;
    drop function if exists schaffe.positions_opened_on();
    drop type if exists schaffe.job_board, schaffe.position_status;
  `);
}
