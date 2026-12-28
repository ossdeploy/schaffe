import type { Knex } from 'knex';
import { goalsView } from './20260301000001_goals.js';
import { changeLogPolicies } from './20260501000001_positions.js';

/**
 * Milestone 5 — OKRs and goals are two things (docs/00_implementation_plan.md §14).
 *
 * OKRs stay in schaffe.goals and get a key (`2026-Q4-ENG-3`) and a confidence rating. The goals tied to bonus payments
 * are new: schaffe.bonus_goals. The current solid manager sets them, the employee acknowledges them, HR reads them and
 * sets the maximum achievement per employee. Nobody else sees them, in the change log neither.
 */

/** Unit of an OKR: the owner unit, or the primary unit of the owner (chosen as in api.people.primary_org_unit_id). */
const ownerUnit = (g: string) => `coalesce(${g}.owner_org_unit_id, (select m.org_unit_id from schaffe.memberships m
        where m.person_id = ${g}.owner_person_id and m.is_primary
        order by schaffe.validity_rank(m.valid_from, m.valid_to), m.valid_from desc limit 1))`;

const keyPrefix = (g: string) => `(to_char(${g}.period_start, case ${g}.period when 'year' then 'YYYY' when 'quarter' then 'YYYY-"Q"Q' else 'YYYY-MM' end)
        || '-' || coalesce((select u.code from schaffe.org_units u where u.id = ${ownerUnit(g)}), 'NA'))`;

// uncorrelated sub-selects: computed once per query (see the goals migration)
const IS_REPORT = `person_id in (select schaffe.my_report_ids())`;
const IS_MINE = `person_id = (select schaffe.current_person_id())`;

// by subject, not by row: the trace of a deleted goal stays visible to the person, their manager and HR
export const BONUS_LOG_RULE = `and (table_name not like 'bonus\\_goal%' or (select schaffe.is_hr())
          or subject_person_id = (select schaffe.current_person_id()) or subject_person_id in (select schaffe.my_report_ids()))`;

const BONUS_CONTENT = ['title', 'description', 'period', 'period_start', 'weight', 'okr_ids'];
const row = (r: 'old' | 'new') => `(${BONUS_CONTENT.map((c) => `${r}.${c}`).join(', ')})`;

export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    -- ── OKRs: key and confidence ───────────────────────────────────────────

    create type schaffe.okr_confidence as enum ('on_track', 'at_risk', 'off_track');
    alter table schaffe.goals add column key text, add column confidence schaffe.okr_confidence;

    -- last number per "<period>-<unit code>"; numbers of deleted OKRs are not reused
    create table schaffe.goal_key_counters (
      prefix text primary key,
      last_number int not null
    );
    alter table schaffe.goal_key_counters enable row level security; -- no policies: used by the trigger only

    -- existing OKRs, by age; without the triggers, or each one would get a change log entry
    alter table schaffe.goals disable trigger user;
    update schaffe.goals g set key = k.prefix || '-' || k.n
      from (select x.id, x.prefix, row_number() over (partition by x.prefix order by x.created_at, x.id) as n
        from (select g.id, g.created_at, ${keyPrefix('g')} as prefix from schaffe.goals g) x) k
      where k.id = g.id;
    alter table schaffe.goals enable trigger user;
    insert into schaffe.goal_key_counters select regexp_replace(g.key, '-\d+$', ''), count(*) from schaffe.goals g group by 1;
    alter table schaffe.goals alter column key set not null, add constraint goals_key unique (key);

    -- The key is set by the database. It stays when the owner changes team or the unit its code, and is only
    -- assigned anew when the OKR itself gets another period or owner.
    create function schaffe.goals_key() returns trigger
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      declare
        v_prefix text;
        v_number int;
      begin
        if tg_op = 'UPDATE' then
          new.key := old.key;
          if (new.period, new.period_start, new.owner_person_id, new.owner_org_unit_id)
              is not distinct from (old.period, old.period_start, old.owner_person_id, old.owner_org_unit_id) then
            return new;
          end if;
        end if;
        v_prefix := ${keyPrefix('new')};
        if tg_op = 'UPDATE' and regexp_replace(old.key, '-\d+$', '') = v_prefix then
          return new;
        end if;
        insert into schaffe.goal_key_counters as c (prefix, last_number) values (v_prefix, 1)
          on conflict (prefix) do update set last_number = c.last_number + 1
          returning c.last_number into v_number;
        new.key := v_prefix || '-' || v_number;
        return new;
      end $$;
    create trigger goals_key before insert or update on schaffe.goals
      for each row execute function schaffe.goals_key();

    ${goalsView(`,
      g.key, g.confidence, ${ownerUnit('g')} as unit_id`)}
    grant usage on type schaffe.okr_confidence to schaffe_employee, schaffe_hr, schaffe_service;

    -- ── goals tied to bonus payments ───────────────────────────────────────

    create table schaffe.bonus_goal_limits (
      person_id uuid primary key references schaffe.people (id) on delete cascade,
      max_percent numeric not null check (max_percent > 0 and max_percent <= 1000),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    comment on table schaffe.bonus_goal_limits is 'Highest achievement of a goal per employee; 100 % without a row.';

    create table schaffe.bonus_goals (
      id uuid primary key default gen_random_uuid(),
      person_id uuid not null references schaffe.people (id) on delete cascade,
      title text not null check (btrim(title) <> ''),
      description text,
      period schaffe.goal_period not null default 'year',
      period_start date not null,
      period_end date generated always as (schaffe.goal_period_end(period, period_start)) stored,
      weight numeric not null check (weight > 0 and weight <= 100),
      -- referenced OKRs; the id of a deleted OKR stays and is ignored
      okr_ids uuid[] not null default '{}',
      achievement numeric check (achievement >= 0),
      acknowledged_at timestamptz,
      created_by uuid default schaffe.current_person_id() references schaffe.people (id) on delete set null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint bonus_goals_period_start check (schaffe.valid_goal_period_start(period, period_start))
    );
    create index bonus_goals_person on schaffe.bonus_goals (person_id);

    create function schaffe.bonus_goals_check() returns trigger
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      declare
        v_max numeric;
      begin
        -- the employee acknowledged something else
        if tg_op = 'UPDATE' and ${row('new')} is distinct from ${row('old')} then
          new.acknowledged_at := null;
        end if;
        -- only when it changes: a limit lowered later leaves past results alone
        if new.achievement is distinct from old.achievement then
          v_max := coalesce((select l.max_percent from schaffe.bonus_goal_limits l where l.person_id = new.person_id), 100);
          if new.achievement > v_max then
            raise exception 'the maximum achievement of this employee is % %%', v_max using errcode = '23514';
          end if;
        end if;
        -- newly referenced OKRs must be visible to the caller; an invisible one looks like a missing one
        if schaffe.jwt_claims() is not null and exists (
            select 1 from unnest(new.okr_ids) x
            where x <> all (coalesce(old.okr_ids, '{}')) and schaffe.goal_access_by_id(x) is null) then
          raise exception 'OKR not found' using errcode = '23503';
        end if;
        return new;
      end $$;
    create trigger bonus_goals_check before insert or update on schaffe.bonus_goals
      for each row execute function schaffe.bonus_goals_check();

    create trigger bonus_goals_set_updated_at before update on schaffe.bonus_goals
      for each row execute function schaffe.set_updated_at();
    create trigger bonus_goal_limits_set_updated_at before update on schaffe.bonus_goal_limits
      for each row execute function schaffe.set_updated_at();
    create trigger bonus_goals_audit after insert or update or delete on schaffe.bonus_goals
      for each row execute function audit.log_change('id');
    create trigger bonus_goal_limits_audit after insert or update or delete on schaffe.bonus_goal_limits
      for each row execute function audit.log_change('person_id');

    alter table schaffe.bonus_goals enable row level security;
    create policy bonus_goals_read on schaffe.bonus_goals for select to schaffe_employee using (${IS_MINE} or ${IS_REPORT});
    create policy bonus_goals_hr_read on schaffe.bonus_goals for select to schaffe_hr using (true);
    create policy bonus_goals_manager_insert on schaffe.bonus_goals for insert to schaffe_employee, schaffe_hr with check (${IS_REPORT});
    create policy bonus_goals_manager_update on schaffe.bonus_goals for update to schaffe_employee, schaffe_hr using (${IS_REPORT}) with check (${IS_REPORT});
    create policy bonus_goals_manager_delete on schaffe.bonus_goals for delete to schaffe_employee, schaffe_hr using (${IS_REPORT});

    alter table schaffe.bonus_goal_limits enable row level security;
    create policy bonus_goal_limits_read on schaffe.bonus_goal_limits for select to schaffe_employee using (${IS_MINE} or ${IS_REPORT});
    create policy bonus_goal_limits_hr on schaffe.bonus_goal_limits for all to schaffe_hr using (true) with check (true);

    create view api.bonus_goals with (security_invoker = true) as
    select
      b.id, b.person_id, b.title, b.description, b.period, b.period_start, b.period_end, b.weight, b.okr_ids,
      b.achievement, b.acknowledged_at, b.created_by, b.created_at, b.updated_at,
      (select p.display_name from schaffe.people p where p.id = b.person_id) as person_name,
      coalesce((select l.max_percent from schaffe.bonus_goal_limits l where l.person_id = b.person_id), 100) as max_percent,
      coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'key', g.key, 'title', g.title) order by g.key)
        from schaffe.goals g where g.id = any (b.okr_ids)), '[]') as okrs, -- RLS: the ones the caller may see
      b.${IS_REPORT} as can_edit
    from schaffe.bonus_goals b; -- single table + scalar subqueries → auto-updatable
    comment on view api.bonus_goals is 'Goals tied to bonus payments: set by the line manager, acknowledged by the employee.';

    create view api.bonus_goal_limits with (security_invoker = true) as
    select l.person_id, l.max_percent, l.created_at, l.updated_at from schaffe.bonus_goal_limits l;
    comment on view api.bonus_goal_limits is 'Highest achievement (percent) of a goal per employee, set by HR; 100 without a row.';

    -- column grants: the person, the creator and the acknowledgement cannot be written directly
    grant select, delete on schaffe.bonus_goals, api.bonus_goals to schaffe_employee, schaffe_hr;
    grant insert (person_id, title, description, period, period_start, weight, okr_ids),
          update (title, description, period, period_start, weight, okr_ids, achievement)
      on schaffe.bonus_goals, api.bonus_goals to schaffe_employee, schaffe_hr;
    grant select on schaffe.bonus_goal_limits, api.bonus_goal_limits to schaffe_employee, schaffe_hr;
    grant insert, update, delete on schaffe.bonus_goal_limits, api.bonus_goal_limits to schaffe_hr;

    -- seen_updated_at: what the employee read is what they acknowledge
    create function api.acknowledge_bonus_goal(bonus_goal_id uuid, seen_updated_at timestamptz) returns void
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      begin
        update schaffe.bonus_goals b set acknowledged_at = now()
          where b.id = $1 and b.updated_at = $2 and b.person_id = schaffe.current_person_id() and b.acknowledged_at is null;
        if not found then
          raise exception 'This goal has changed or is not yours to acknowledge. Reload and read it again.';
        end if;
      end $$;
    comment on function api.acknowledge_bonus_goal(uuid, timestamptz) is
      'The employee acknowledges their goal as last read (updated_at of the row they saw).';
    revoke execute on function api.acknowledge_bonus_goal(uuid, timestamptz) from public;
    grant execute on function api.acknowledge_bonus_goal(uuid, timestamptz) to schaffe_employee, schaffe_hr;

    ${changeLogPolicies(true, BONUS_LOG_RULE)}
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    -- the entries stay in the append-only log; without a rule every employee could read them
    ${changeLogPolicies(true, `and table_name not like 'bonus\\_goal%'`)}
    drop function if exists api.acknowledge_bonus_goal(uuid, timestamptz);
    drop view if exists api.bonus_goals, api.bonus_goal_limits;
    drop table if exists schaffe.bonus_goals, schaffe.bonus_goal_limits;
    drop function if exists schaffe.bonus_goals_check();

    drop view api.goals;
    drop trigger goals_key on schaffe.goals;
    drop function schaffe.goals_key();
    drop table schaffe.goal_key_counters;
    alter table schaffe.goals drop column key, drop column confidence;
    drop type schaffe.okr_confidence;
    ${goalsView()}
    grant select on api.goals to schaffe_employee, schaffe_hr, schaffe_service;
    grant insert, update, delete on api.goals to schaffe_employee, schaffe_hr;
  `);
}
