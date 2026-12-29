import type { Knex } from 'knex';

/**
 * Company deadlines (evaluation, growth talks, goals) per level of the hierarchy. HR sets them; everyone else sees those of
 * their own level, line managers also those of their direct reports. The app warns about a wrong order, nothing refuses it.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    create function schaffe.my_level() returns int
      language sql stable security definer set search_path = pg_catalog
      as $$
        with recursive chain (id, depth) as (
          select schaffe.current_person_id(), 0 where schaffe.current_person_id() is not null
          union all
          select r.manager_id, c.depth + 1
          from chain c join schaffe.reporting_lines r on r.person_id = c.id and r.line_type = 'solid' and schaffe.is_current(r.valid_from, r.valid_to)
          where c.depth < 64
        )
        select max(depth) from chain
      $$;
    comment on function schaffe.my_level() is 'Current solid reporting lines from the caller up to the top; 0: no manager.';

    create function schaffe.i_have_reports() returns boolean
      language sql stable security definer set search_path = pg_catalog
      as $$
        select exists (select from schaffe.reporting_lines r
          where r.manager_id = schaffe.current_person_id() and r.line_type = 'solid' and schaffe.is_current(r.valid_from, r.valid_to))
      $$;
    revoke execute on function schaffe.my_level(), schaffe.i_have_reports() from public;
    grant execute on function schaffe.my_level(), schaffe.i_have_reports() to schaffe_employee, schaffe_hr;

    create table schaffe.deadlines (
      id uuid primary key default gen_random_uuid(),
      period int not null check (period between 2000 and 2200),
      level int not null check (level between 0 and 64),
      step text not null check (step in ('performance_self', 'performance_manager', 'growth_person', 'growth_manager', 'growth_talk',
        'goals_set', 'goals_check', 'goals_talk', 'goals_ack', 'bonus_self', 'bonus_manager')),
      starts_on date,
      due_on date not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique (period, level, step),
      constraint deadlines_end_after_start check (due_on >= starts_on)
    );
    comment on column schaffe.deadlines.period is 'The year it is about: the evaluation of 2026 may be due in 2027.';
    create trigger deadlines_set_updated_at before update on schaffe.deadlines
      for each row execute function schaffe.set_updated_at();

    create table schaffe.deadline_settings (
      only_row boolean primary key default true check (only_row),
      buffer_days int not null default 14 check (buffer_days between 0 and 365)
    );
    comment on table schaffe.deadline_settings is 'Days wanted between two levels, before the app warns.';
    insert into schaffe.deadline_settings default values;

    alter table schaffe.deadlines enable row level security;
    alter table schaffe.deadline_settings enable row level security;
    create policy deadlines_read on schaffe.deadlines for select to schaffe_employee
      using (level = (select schaffe.my_level()) or (level = (select schaffe.my_level()) + 1 and (select schaffe.i_have_reports())));
    create policy deadlines_hr on schaffe.deadlines for all to schaffe_hr using (true) with check (true);
    create policy deadline_settings_hr on schaffe.deadline_settings for all to schaffe_hr using (true) with check (true);

    create view api.deadlines with (security_invoker = true) as
      select id, period, level, step, starts_on, due_on from schaffe.deadlines;
    comment on view api.deadlines is 'Company deadlines per level of the hierarchy. HR sets them.';
    create view api.deadline_settings with (security_invoker = true) as select buffer_days from schaffe.deadline_settings;
    comment on view api.deadline_settings is 'Days wanted between the deadlines of two levels. HR only.';
    grant select on schaffe.deadlines, api.deadlines to schaffe_employee, schaffe_hr;
    grant insert, update, delete on schaffe.deadlines, api.deadlines to schaffe_hr;
    grant select, update on schaffe.deadline_settings, api.deadline_settings to schaffe_hr;

    create function api.my_deadlines()
      returns table (about text, period int, step text, starts_on date, due_on date)
      language sql stable
      as $$
        select case when d.level = l.mine then 'me' else 'reports' end, d.period, d.step, d.starts_on, d.due_on
        from schaffe.deadlines d cross join (select schaffe.my_level() as mine) l
        where d.level = l.mine or (d.level = l.mine + 1 and schaffe.i_have_reports())
        order by d.due_on, d.step
      $$;
    comment on function api.my_deadlines() is 'Company deadlines about the caller and about their direct reports.';

    create function api.hierarchy_levels()
      returns table (level int, people int)
      language sql stable
      as $$
        with recursive line as (
          select r.person_id, r.manager_id from schaffe.reporting_lines r where r.line_type = 'solid' and schaffe.is_current(r.valid_from, r.valid_to)
        ), tree (id, level) as (
          select p.id, 0 from schaffe.people p
          where p.start_date <= current_date and (p.end_date is null or p.end_date >= current_date) and not exists (select from line where person_id = p.id)
          union all
          select line.person_id, t.level + 1 from tree t join line on line.manager_id = t.id where t.level < 64
        )
        select level, count(*)::int from tree group by level order by level
      $$;
    comment on function api.hierarchy_levels() is 'People per level of the solid reporting lines; 0: no manager. HR only.';
    revoke execute on function api.my_deadlines(), api.hierarchy_levels() from public;
    grant execute on function api.my_deadlines() to schaffe_employee, schaffe_hr;
    grant execute on function api.hierarchy_levels() to schaffe_hr;
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    drop function api.my_deadlines(), api.hierarchy_levels();
    drop view api.deadlines, api.deadline_settings;
    drop table schaffe.deadlines, schaffe.deadline_settings;
    drop function schaffe.my_level(), schaffe.i_have_reports();
  `);
}
