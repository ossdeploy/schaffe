import type { Knex } from 'knex';

/** Periods a line manager sets goals for: created first, then filled with the goals of the reports. */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    create table schaffe.goal_periods (
      manager_id uuid not null default schaffe.current_person_id() references schaffe.people (id) on delete cascade,
      period schaffe.goal_period not null,
      period_start date not null,
      period_end date generated always as (schaffe.goal_period_end(period, period_start)) stored,
      created_at timestamptz not null default now(),
      primary key (manager_id, period, period_start),
      constraint goal_periods_period_start check (schaffe.valid_goal_period_start(period, period_start))
    );
    comment on table schaffe.goal_periods is 'Reporting periods a line manager has opened for the goals of their reports.';
    alter table schaffe.goal_periods enable row level security;
    create policy goal_periods_own on schaffe.goal_periods for all to schaffe_employee, schaffe_hr
      using (manager_id = schaffe.current_person_id()) with check (manager_id = schaffe.current_person_id());

    create view api.goal_periods with (security_invoker = true) as
      select period, period_start, period_end, created_at from schaffe.goal_periods;
    comment on view api.goal_periods is 'The reporting periods the caller has opened for the goals of their reports.';
    grant select, delete on schaffe.goal_periods, api.goal_periods to schaffe_employee, schaffe_hr;
    grant insert (period, period_start) on schaffe.goal_periods, api.goal_periods to schaffe_employee, schaffe_hr;
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`drop view api.goal_periods; drop table schaffe.goal_periods;`);
}
