import type { Knex } from 'knex';

/**
 * Milestone 3 — goals & OKRs (docs/00_implementation_plan.md §11).
 *
 * Tables (schaffe): goals, goal_key_results, goal_shares. Visibility is enforced in the database through
 * schaffe.goal_access() (owner | manager | creator | shared | hr | public | null) in the RLS policies;
 * private goals are invisible even to HR. The change log hides goal rows the caller cannot see.
 */

export const GOAL_TABLES = ['goals', 'goal_key_results', 'goal_shares'] as const;

type GoalCols = Record<'id' | 'owner_person_id' | 'owner_org_unit_id' | 'created_by' | 'visibility', string>;
const GOAL_COLUMNS: GoalCols = { id: 'id', owner_person_id: 'owner_person_id', owner_org_unit_id: 'owner_org_unit_id', created_by: 'created_by', visibility: 'visibility' };
const G_COLUMNS: GoalCols = { id: 'g.id', owner_person_id: 'g.owner_person_id', owner_org_unit_id: 'g.owner_org_unit_id', created_by: 'g.created_by', visibility: 'g.visibility' };

/**
 * The caller's relation to a goal, first match wins: owner | manager | creator | shared | hr | public | null (invisible).
 * owner = owner person, or lead/deputy of the owner unit; manager = solid manager of the owner person, or lead/deputy of a
 * unit above the owner unit (not for private goals). One expression for the RLS policies, api.goals and
 * schaffe.goal_access(): the id sets and the caller (`(select …)`) are uncorrelated sub-selects, computed once per query.
 */
const goalAccessSql = (c: GoalCols) => `(case
          when ${c.owner_person_id} = (select schaffe.current_person_id()) or ${c.owner_org_unit_id} in (select schaffe.my_led_unit_ids()) then 'owner'
          when ${c.visibility} <> 'private' and (${c.owner_person_id} in (select schaffe.my_report_ids())
            or ${c.owner_org_unit_id} in (select schaffe.my_led_subunit_ids())) then 'manager'
          when ${c.created_by} = (select schaffe.current_person_id()) then 'creator'
          when ${c.visibility} = 'shared' and ${c.id} in (select schaffe.my_shared_goal_ids()) then 'shared'
          when ${c.visibility} <> 'private' and (select schaffe.is_hr()) then 'hr'
          when ${c.visibility} = 'public' then 'public'
        end)`;

/** `api.goals`; later migrations append columns (`create or replace view` allows that at the end only). */
export const goalsView = (extraColumns = '') => String.raw`
    create or replace view api.goals with (security_invoker = true) as
    select
      g.id, g.title, g.description, g.period, g.period_start, g.period_end, g.owner_person_id, g.owner_org_unit_id,
      g.parent_id, g.visibility, g.status, g.created_by, g.created_at, g.updated_at,
      case when g.owner_person_id is not null then 'person' else 'org_unit' end as owner_kind,
      coalesce(
        (select p.display_name from schaffe.people p where p.id = g.owner_person_id),
        (select u.name from schaffe.org_units u where u.id = g.owner_org_unit_id)
      ) as owner_name,
      (select pg.title from schaffe.goals pg where pg.id = g.parent_id) as parent_title,
      g.progress, g.key_result_count,
      ${goalAccessSql(G_COLUMNS)} as my_access,
      schaffe.goal_access_can_edit(${goalAccessSql(G_COLUMNS)}) as can_edit${extraColumns}
    from schaffe.goals g; -- single table + scalar subqueries → auto-updatable`;

/** audit.log_change() as of the growth talks migration + goal subjects (marked ▶). */
const auditFunction = (withGoals: boolean) => String.raw`
    create or replace function audit.log_change() returns trigger
      language plpgsql security definer set search_path = pg_catalog
      as $$
      declare
        claims jsonb := schaffe.jwt_claims();
        v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
        v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
        v_row jsonb := coalesce(v_new, v_old);
        v_id_col text := coalesce(tg_argv[0], 'id');
        v_changed text[];
        v_person uuid;
        v_unit uuid;
      begin
        if tg_op = 'UPDATE' then
          select array_agg(n.key order by n.key) into v_changed
          from jsonb_each(v_new) n
          where n.key <> 'updated_at' and n.value is distinct from (v_old -> n.key)${withGoals ? `
            and not (tg_table_name = 'goals' and n.key in ('progress', 'key_result_count'))` : ''};
          if v_changed is null then
            return null; -- nothing but updated_at changed
          end if;
        end if;

        -- private notes: never store the text
        if tg_table_name = 'growth_talk_private_notes' then
          v_old := case when v_old is not null then jsonb_set(v_old, '{body}', '{"redacted": true}') end;
          v_new := case when v_new is not null then jsonb_set(v_new, '{body}', '{"redacted": true}') end;
        end if;

        v_person := case tg_table_name
          when 'people' then (v_row ->> 'id')::uuid
          when 'growth_talk_action_items' then (select t.person_id from schaffe.growth_talks t where t.id = (v_row ->> 'talk_id')::uuid)
          when 'growth_talk_private_notes' then null
          else (v_row ->> 'person_id')::uuid
        end;
        v_unit := case tg_table_name
          when 'org_units' then (v_row ->> 'id')::uuid
          when 'org_unit_edges' then (v_row ->> 'child_id')::uuid
          else (v_row ->> 'org_unit_id')::uuid
        end;
        ${
          withGoals
            ? `-- ▶ goal rows are about the goal's owner
        if tg_table_name = 'goals' then
          v_person := (v_row ->> 'owner_person_id')::uuid;
          v_unit := (v_row ->> 'owner_org_unit_id')::uuid;
        elsif tg_table_name in ('goal_key_results', 'goal_shares') then
          select g.owner_person_id, g.owner_org_unit_id into v_person, v_unit
          from schaffe.goals g where g.id = (v_row ->> 'goal_id')::uuid;
        end if;`
            : ''
        }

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
          v_person,
          v_unit
        );
        return null;
      end $$;
`;

export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    create type schaffe.goal_period as enum ('year', 'quarter', 'month');
    create type schaffe.goal_visibility as enum ('public', 'shared', 'private');
    create type schaffe.goal_status as enum ('active', 'achieved', 'missed', 'cancelled');

    create function schaffe.goal_period_end(period schaffe.goal_period, period_start date) returns date
      language sql immutable
      set search_path = pg_catalog
      as $$
        select ($2 + case $1 when 'year' then interval '1 year' when 'quarter' then interval '3 months' else interval '1 month' end
          - interval '1 day')::date
      $$;

    create function schaffe.valid_goal_period_start(period schaffe.goal_period, period_start date) returns boolean
      language sql immutable
      set search_path = pg_catalog
      as $$
        select extract(day from $2) = 1 and case $1
          when 'year' then extract(month from $2) = 1
          when 'quarter' then extract(month from $2) in (1, 4, 7, 10)
          else true
        end
      $$;

    -- (current − start) / (target − start), clamped to 0..1 (works for decreasing targets too)
    create function schaffe.key_result_progress(start_value numeric, target_value numeric, current_value numeric) returns numeric
      language sql immutable
      set search_path = pg_catalog
      as $$ select greatest(0, least(1, ($3 - $1) / nullif($2 - $1, 0))) $$;

    -- ── tables ─────────────────────────────────────────────────────────────

    create table schaffe.goals (
      id uuid primary key default gen_random_uuid(),
      title text not null check (btrim(title) <> ''),
      description text,
      period schaffe.goal_period not null default 'quarter',
      period_start date not null,
      period_end date generated always as (schaffe.goal_period_end(period, period_start)) stored,
      owner_person_id uuid references schaffe.people (id) on delete cascade,
      owner_org_unit_id uuid references schaffe.org_units (id) on delete cascade,
      parent_id uuid references schaffe.goals (id) on delete set null,
      visibility schaffe.goal_visibility not null default 'public',
      status schaffe.goal_status not null default 'active',
      -- maintained from the key results by schaffe.goal_rollup() (read-only for callers, not in the change log)
      progress numeric,
      key_result_count int not null default 0,
      created_by uuid default schaffe.current_person_id() references schaffe.people (id) on delete set null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint goals_period_start check (schaffe.valid_goal_period_start(period, period_start)),
      constraint goals_one_owner check ((owner_person_id is null) <> (owner_org_unit_id is null)),
      constraint goals_not_own_parent check (parent_id <> id)
    );
    create index goals_period on schaffe.goals (period_start, period_end);
    create index goals_owner_person on schaffe.goals (owner_person_id);
    create index goals_owner_org_unit on schaffe.goals (owner_org_unit_id);
    create index goals_parent on schaffe.goals (parent_id);

    create table schaffe.goal_key_results (
      id uuid primary key default gen_random_uuid(),
      goal_id uuid not null references schaffe.goals (id) on delete cascade,
      title text not null check (btrim(title) <> ''),
      start_value numeric not null default 0,
      target_value numeric not null,
      current_value numeric not null default 0,
      unit text,
      sort_order int not null default 0,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint goal_key_results_target check (target_value <> start_value)
    );
    create index goal_key_results_goal on schaffe.goal_key_results (goal_id, sort_order);

    create table schaffe.goal_shares (
      goal_id uuid not null references schaffe.goals (id) on delete cascade,
      person_id uuid not null references schaffe.people (id) on delete cascade,
      created_at timestamptz not null default now(),
      primary key (goal_id, person_id)
    );
    create index goal_shares_person on schaffe.goal_shares (person_id);

    -- ── access ─────────────────────────────────────────────────────────────

    -- The caller's relations as id sets (security definer: no RLS on goal_shares). Used as uncorrelated
    -- "x in (select …)" sub-selects, so each set is computed once per query, not once per goal row.
    create function schaffe.my_report_ids() returns setof uuid
      language sql stable security definer
      set search_path = pg_catalog
      as $$
        select r.person_id from schaffe.reporting_lines r
        where r.manager_id = schaffe.current_person_id() and r.line_type = 'solid' and schaffe.is_current(r.valid_from, r.valid_to)
      $$;

    create function schaffe.my_led_unit_ids() returns setof uuid
      language sql stable security definer
      set search_path = pg_catalog
      as $$
        select m.org_unit_id from schaffe.memberships m
        where m.person_id = schaffe.current_person_id() and m.role in ('lead', 'deputy') and schaffe.is_current(m.valid_from, m.valid_to)
      $$;

    -- units strictly below the units I lead (primary or secondary edges, transitively)
    create function schaffe.my_led_subunit_ids() returns setof uuid
      language sql stable security definer
      set search_path = pg_catalog
      as $$
        with recursive down (id) as (
          select e.child_id from schaffe.org_unit_edges e where e.parent_id in (select schaffe.my_led_unit_ids())
          union
          select e.child_id from schaffe.org_unit_edges e join down on e.parent_id = down.id
        )
        select id from down
      $$;

    create function schaffe.my_shared_goal_ids() returns setof uuid
      language sql stable security definer
      set search_path = pg_catalog
      as $$ select s.goal_id from schaffe.goal_shares s where s.person_id = schaffe.current_person_id() $$;

    -- Relation of the caller to a goal (same expression as the RLS policy and api.goals — see goalAccessSql).
    create function schaffe.goal_access(
      goal_id uuid, owner_person_id uuid, owner_org_unit_id uuid, created_by uuid, visibility schaffe.goal_visibility
    ) returns text
      language sql stable
      set search_path = pg_catalog
      as $$ select ${goalAccessSql({ id: '$1', owner_person_id: '$2', owner_org_unit_id: '$3', created_by: '$4', visibility: '$5' })} $$;

    create function schaffe.goal_access_can_edit(access text) returns boolean
      language sql immutable
      set search_path = pg_catalog
      as $$ select coalesce($1 in ('owner', 'manager', 'creator', 'hr'), false) $$;

    -- by id (bypasses RLS: used by the policies of the child tables and the change log)
    create function schaffe.goal_access_by_id(goal_id uuid) returns text
      language sql stable security definer
      set search_path = pg_catalog
      as $$
        select schaffe.goal_access(g.id, g.owner_person_id, g.owner_org_unit_id, g.created_by, g.visibility)
        from schaffe.goals g where g.id = $1
      $$;

    -- created_by is set by the database; the parent must be visible, contain the period and not create a cycle;
    -- children must stay inside a changed period. Direct DB sessions (seed) are trusted.
    create function schaffe.goals_check() returns trigger
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      declare
        trusted boolean := schaffe.jwt_claims() is null;
        p record;
        hops int := 0;
        cur uuid;
      begin
        if not trusted and coalesce(current_setting('schaffe.goal_rollup', true), '') <> 'on' then
          new.created_by := case when tg_op = 'INSERT' then schaffe.current_person_id() else old.created_by end;
          new.progress := case when tg_op = 'INSERT' then null else old.progress end;
          new.key_result_count := case when tg_op = 'INSERT' then 0 else old.key_result_count end;
          -- moving a goal to another owner needs rights on the new owner (as for insert: "creator" does not count)
          if tg_op = 'UPDATE' and (new.owner_person_id is distinct from old.owner_person_id or new.owner_org_unit_id is distinct from old.owner_org_unit_id)
              and not schaffe.goal_access_can_edit(schaffe.goal_access(new.id, new.owner_person_id, new.owner_org_unit_id, null, new.visibility)) then
            raise exception 'you may not assign goals to this owner' using errcode = '42501';
          end if;
        end if;
        if new.parent_id is not null and (tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id
            or new.period is distinct from old.period or new.period_start is distinct from old.period_start) then
          select g.* into p from schaffe.goals g where g.id = new.parent_id;
          -- an invisible parent looks like a missing one
          if not found or (not trusted and (tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id)
              and schaffe.goal_access_by_id(new.parent_id) is null) then
            raise exception 'parent goal not found' using errcode = '23503';
          end if;
          if p.period_start > new.period_start or p.period_end < schaffe.goal_period_end(new.period, new.period_start) then
            raise exception 'the parent goal''s period (% – %) must contain this goal''s period', p.period_start, p.period_end
              using errcode = '23514';
          end if;
          cur := new.parent_id;
          while cur is not null loop
            if cur = new.id then
              raise exception 'goal alignment would create a cycle' using errcode = '23514';
            end if;
            hops := hops + 1;
            exit when hops > 64;
            select g.parent_id into cur from schaffe.goals g where g.id = cur;
          end loop;
        end if;
        if tg_op = 'UPDATE' and (new.period is distinct from old.period or new.period_start is distinct from old.period_start)
            and exists (select 1 from schaffe.goals c where c.parent_id = new.id
              and (c.period_start < new.period_start or c.period_end > schaffe.goal_period_end(new.period, new.period_start))) then
          raise exception 'aligned goals must stay inside the period of this goal' using errcode = '23514';
        end if;
        return new;
      end $$;
    create trigger goals_check before insert or update on schaffe.goals
      for each row execute function schaffe.goals_check();
  `);

  await knex.raw(String.raw`
    -- goals.progress / key_result_count from the key results (security definer: the caller may lack RLS rights on
    -- the goal row only through visibility it already passed; the flag lets goals_check accept the two columns)
    create function schaffe.goal_rollup() returns trigger
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      declare
        gid uuid;
      begin
        perform set_config('schaffe.goal_rollup', 'on', true);
        for gid in select distinct x from unnest(array[
            case when tg_op <> 'INSERT' then old.goal_id end, case when tg_op <> 'DELETE' then new.goal_id end]) x where x is not null loop
          update schaffe.goals g set (progress, key_result_count) = (
            select round(avg(schaffe.key_result_progress(k.start_value, k.target_value, k.current_value)), 4), count(*)::int
            from schaffe.goal_key_results k where k.goal_id = gid)
          where g.id = gid;
        end loop;
        perform set_config('schaffe.goal_rollup', '', true);
        return null;
      end $$;
    create trigger goal_key_results_rollup after insert or update or delete on schaffe.goal_key_results
      for each row execute function schaffe.goal_rollup();
  `);

  for (const table of GOAL_TABLES) {
    await knex.raw(`
      ${table === 'goal_shares' ? '' : `create trigger ${table}_set_updated_at before update on schaffe.${table} for each row execute function schaffe.set_updated_at();`}
      create trigger ${table}_audit after insert or update or delete on schaffe.${table}
        for each row execute function audit.log_change('${table === 'goal_shares' ? 'goal_id' : 'id'}');
      alter table schaffe.${table} enable row level security;
    `);
  }

  await knex.raw(String.raw`
    create policy goals_read on schaffe.goals for select to schaffe_employee, schaffe_hr, schaffe_service
      using (${goalAccessSql(GOAL_COLUMNS)} is not null);
    -- insert: "creator" does not count (else anyone could create goals for anyone)
    create policy goals_insert on schaffe.goals for insert to schaffe_employee, schaffe_hr
      with check (schaffe.goal_access_can_edit(${goalAccessSql({ ...GOAL_COLUMNS, created_by: 'null' })}));
    create policy goals_update on schaffe.goals for update to schaffe_employee, schaffe_hr
      using (schaffe.goal_access_can_edit(${goalAccessSql(GOAL_COLUMNS)}))
      with check (schaffe.goal_access_can_edit(${goalAccessSql(GOAL_COLUMNS)}));
    create policy goals_delete on schaffe.goals for delete to schaffe_employee, schaffe_hr
      using (schaffe.goal_access_can_edit(${goalAccessSql(GOAL_COLUMNS)}));

    -- key results / shares follow their goal: a primary-key lookup of the goal under its RLS (cheap per row; a
    -- "goal_id in (select … from goals)" set would be rebuilt for every row of api.goals' correlated sub-selects).
    create policy goal_key_results_read on schaffe.goal_key_results for select to schaffe_employee, schaffe_hr, schaffe_service
      using (exists (select 1 from schaffe.goals g where g.id = goal_key_results.goal_id));
    create policy goal_key_results_write on schaffe.goal_key_results for all to schaffe_employee, schaffe_hr
      using (exists (select 1 from schaffe.goals g where g.id = goal_key_results.goal_id and schaffe.goal_access_can_edit(${goalAccessSql(G_COLUMNS)})))
      with check (exists (select 1 from schaffe.goals g where g.id = goal_key_results.goal_id and schaffe.goal_access_can_edit(${goalAccessSql(G_COLUMNS)})));

    create policy goal_shares_read on schaffe.goal_shares for select to schaffe_employee, schaffe_hr, schaffe_service
      using (exists (select 1 from schaffe.goals g where g.id = goal_shares.goal_id));
    create policy goal_shares_write on schaffe.goal_shares for all to schaffe_employee, schaffe_hr
      using (exists (select 1 from schaffe.goals g where g.id = goal_shares.goal_id and schaffe.goal_access_can_edit(${goalAccessSql(G_COLUMNS)})))
      with check (exists (select 1 from schaffe.goals g where g.id = goal_shares.goal_id and schaffe.goal_access_can_edit(${goalAccessSql(G_COLUMNS)})));

    grant select on schaffe.goals, schaffe.goal_key_results, schaffe.goal_shares to schaffe_employee, schaffe_hr, schaffe_service;
    grant insert, update, delete on schaffe.goals, schaffe.goal_key_results, schaffe.goal_shares to schaffe_employee, schaffe_hr;

    -- ── change log: goal rows only while the goal is visible (or for the actor) ─────────────
    -- The visible goal ids come from a subquery on schaffe.goals (its RLS applies to the caller), evaluated once per
    -- query as a hashed set — a per-row access check over ~17k goal rows took seconds.

    ${auditFunction(true)}

    -- the goal a change-log row is about (goals: row_id; goal_shares are audited with id column goal_id)
    create function schaffe.change_log_goal_id(table_name text, row_id uuid, old_data jsonb, new_data jsonb) returns uuid
      language sql immutable -- no SET clause: inlined into the change-log policy (built-in operators only)
      as $$ select case when $1 in ('goals', 'goal_shares') then $2 else (coalesce($4, $3) ->> 'goal_id')::uuid end $$;

    drop policy change_log_read on audit.change_log;
    drop policy change_log_hr_read on audit.change_log;
    create policy change_log_read on audit.change_log for select to schaffe_employee, schaffe_service
      using (actor_sub = schaffe.current_person_id()::text or (table_name not like 'growth\_talk%'
        and (table_name not like 'goal%' or schaffe.change_log_goal_id(table_name, row_id, old_data, new_data) in (select g.id from schaffe.goals g))));
    create policy change_log_hr_read on audit.change_log for select to schaffe_hr
      using (actor_sub = schaffe.current_person_id()::text or (table_name <> 'growth_talk_private_notes'
        and (table_name not like 'goal%' or schaffe.change_log_goal_id(table_name, row_id, old_data, new_data) in (select g.id from schaffe.goals g))));

    -- ── api views ──────────────────────────────────────────────────────────

    ${goalsView()}

    create view api.goal_key_results with (security_invoker = true) as
    select
      k.id, k.goal_id, k.title, k.start_value, k.target_value, k.current_value, k.unit, k.sort_order, k.created_at, k.updated_at,
      schaffe.key_result_progress(k.start_value, k.target_value, k.current_value) as progress
    from schaffe.goal_key_results k;

    create view api.goal_shares with (security_invoker = true) as
    select s.goal_id, s.person_id, s.created_at,
      (select p.display_name from schaffe.people p where p.id = s.person_id) as person_name
    from schaffe.goal_shares s;

    grant select on api.goals, api.goal_key_results, api.goal_shares to schaffe_employee, schaffe_hr, schaffe_service;
    grant insert, update, delete on api.goals, api.goal_key_results, api.goal_shares to schaffe_employee, schaffe_hr;
    grant usage on type schaffe.goal_period, schaffe.goal_visibility, schaffe.goal_status
      to schaffe_employee, schaffe_hr, schaffe_service;
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    drop view if exists api.goal_shares, api.goal_key_results, api.goals;

    drop policy change_log_read on audit.change_log;
    drop policy change_log_hr_read on audit.change_log;
    create policy change_log_read on audit.change_log for select to schaffe_employee, schaffe_service
      using (table_name not like 'growth\_talk%' or actor_sub = schaffe.current_person_id()::text);
    create policy change_log_hr_read on audit.change_log for select to schaffe_hr
      using (table_name <> 'growth_talk_private_notes' or actor_sub = schaffe.current_person_id()::text);
    drop function if exists schaffe.change_log_goal_id(text, uuid, jsonb, jsonb);
    ${auditFunction(false)}

    drop table if exists schaffe.goal_shares, schaffe.goal_key_results, schaffe.goals cascade;
    drop function if exists schaffe.goal_rollup(), schaffe.goals_check(), schaffe.goal_access_by_id(uuid), schaffe.goal_access_can_edit(text),
      schaffe.goal_access(uuid, uuid, uuid, uuid, schaffe.goal_visibility), schaffe.my_shared_goal_ids(), schaffe.my_led_subunit_ids(),
      schaffe.my_led_unit_ids(), schaffe.my_report_ids(), schaffe.key_result_progress(numeric, numeric, numeric),
      schaffe.valid_goal_period_start(schaffe.goal_period, date), schaffe.goal_period_end(schaffe.goal_period, date);
    drop type if exists schaffe.goal_status, schaffe.goal_visibility, schaffe.goal_period;
  `);
}
