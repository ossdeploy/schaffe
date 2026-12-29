import type { Knex } from 'knex';

/** Lowest achievement of a goal per employee, next to the highest; the same goal for several employees. */

const check = (withMin: boolean) => `
  create or replace function schaffe.bonus_goals_check() returns trigger
    language plpgsql security definer
    set search_path = pg_catalog
    as $$
    declare
      v_min numeric;
      v_max numeric;
    begin
      -- the employee acknowledged something else
      if tg_op = 'UPDATE' and (new.title, new.description, new.period, new.period_start, new.weight, new.okr_ids)
          is distinct from (old.title, old.description, old.period, old.period_start, old.weight, old.okr_ids) then
        new.acknowledged_at := null;
      end if;
      -- only when it changes: a limit changed later leaves past results alone
      if new.achievement is distinct from old.achievement then
        select ${withMin ? 'l.min_percent' : '0'}, l.max_percent into v_min, v_max from schaffe.bonus_goal_limits l where l.person_id = new.person_id;
        if new.achievement > coalesce(v_max, 100) then
          raise exception 'the maximum achievement of this employee is % %%', coalesce(v_max, 100) using errcode = '23514';
        end if;
        if new.achievement < coalesce(v_min, 0) then
          raise exception 'the minimum achievement of this employee is % %%', coalesce(v_min, 0) using errcode = '23514';
        end if;
      end if;
      -- newly referenced OKRs must be visible to the caller; an invisible one looks like a missing one
      if schaffe.jwt_claims() is not null and exists (
          select 1 from unnest(new.okr_ids) x
          where x <> all (coalesce(old.okr_ids, '{}')) and schaffe.okr_access_by_id(x) is null) then
        raise exception 'OKR not found' using errcode = '23503';
      end if;
      return new;
    end $$;`;

const views = (withMin: boolean) => `
  create or replace view api.bonus_goals with (security_invoker = true) as
  select
    b.id, b.person_id, b.title, b.description, b.period, b.period_start, b.period_end, b.weight, b.okr_ids,
    b.achievement, b.acknowledged_at, b.created_by, b.created_at, b.updated_at,
    (select p.display_name from schaffe.people p where p.id = b.person_id) as person_name,
    coalesce((select l.max_percent from schaffe.bonus_goal_limits l where l.person_id = b.person_id), 100) as max_percent,
    coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'key', g.key, 'title', g.title) order by g.key)
      from schaffe.okrs g where g.id = any (b.okr_ids)), '[]') as okrs, -- RLS: the ones the caller may see
    b.person_id in (select schaffe.my_report_ids()) as can_edit
    ${withMin ? ', coalesce((select l.min_percent from schaffe.bonus_goal_limits l where l.person_id = b.person_id), 0) as min_percent, b.shared_id, b.forked_from' : ''}
  from schaffe.bonus_goals b;
  create or replace view api.bonus_goal_limits with (security_invoker = true) as
  select l.person_id, l.max_percent, l.created_at, l.updated_at ${withMin ? ', l.min_percent' : ''} from schaffe.bonus_goal_limits l;`;

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    alter table schaffe.bonus_goal_limits
      add column min_percent numeric not null default 0 check (min_percent >= 0),
      add constraint bonus_goal_limits_range check (min_percent < max_percent);
    alter table schaffe.bonus_goals add column shared_id uuid not null default gen_random_uuid(), add column forked_from uuid;
    comment on column schaffe.bonus_goals.forked_from is 'shared_id of the shared goal this one is a changed version of.';
    comment on column schaffe.bonus_goals.shared_id is 'The same for all copies of a goal given to several employees.';
    comment on table schaffe.bonus_goal_limits is 'Lowest and highest achievement of a goal per employee; 0 to 100 % without a row.';
    ${check(true)}
    ${views(true)}
    comment on view api.bonus_goal_limits is 'Lowest and highest achievement (percent) of a goal per employee, set by HR; 0 to 100 without a row.';
    grant insert (shared_id, forked_from), update (shared_id, forked_from) on schaffe.bonus_goals, api.bonus_goals to schaffe_employee, schaffe_hr;
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    drop view api.bonus_goals, api.bonus_goal_limits;
    ${check(false)}
    alter table schaffe.bonus_goals drop column shared_id, drop column forked_from;
    alter table schaffe.bonus_goal_limits drop constraint bonus_goal_limits_range, drop column min_percent;
    comment on table schaffe.bonus_goal_limits is 'Highest achievement of a goal per employee; 100 % without a row.';
    ${views(false)}
    comment on view api.bonus_goals is 'Goals tied to bonus payments: set by the line manager, acknowledged by the employee.';
    comment on view api.bonus_goal_limits is 'Highest achievement (percent) of a goal per employee, set by HR; 100 without a row.';
    grant select, delete on api.bonus_goals to schaffe_employee, schaffe_hr;
    grant insert (person_id, title, description, period, period_start, weight, okr_ids),
          update (title, description, period, period_start, weight, okr_ids, achievement)
      on api.bonus_goals to schaffe_employee, schaffe_hr;
    grant select on api.bonus_goal_limits to schaffe_employee, schaffe_hr;
    grant insert, update, delete on api.bonus_goal_limits to schaffe_hr;
  `);
}
