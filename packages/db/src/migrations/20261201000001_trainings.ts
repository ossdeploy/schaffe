import type { Knex } from 'knex';

/**
 * Trainings (docs/00_implementation_plan.md §18): SCORM courses, assigned to org units, with who passed what and when.
 *
 * An assignment gives every current member of the unit (and of the units below) a training_record with a due date.
 * schaffe.sync_training_records() keeps the records in line with the directory: joiners get one, leavers' records end.
 * training_attempts is the evidence: it survives the deletion of an assignment.
 */
const TABLES = ['trainings', 'training_assignments', 'training_records', 'training_attempts'] as const;

export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    create type schaffe.training_attempt_status as enum ('in_progress', 'passed', 'failed');

    create table schaffe.trainings (
      id uuid primary key default gen_random_uuid(),
      title text not null check (btrim(title) <> ''),
      description text,
      package_name text, -- set by the backend with app_private.scorm_packages; null = no course yet
      package_uploaded_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create table schaffe.training_assignments (
      id uuid primary key default gen_random_uuid(),
      training_id uuid not null references schaffe.trainings (id) on delete cascade,
      org_unit_id uuid not null references schaffe.org_units (id) on delete cascade,
      include_subunits boolean not null default true,
      assigned_on date not null default current_date,
      due_on date not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint training_assignments_due check (due_on >= assigned_on)
    );
    create index training_assignments_training on schaffe.training_assignments (training_id);
    create index training_assignments_org_unit on schaffe.training_assignments (org_unit_id);

    create table schaffe.training_records (
      id uuid primary key default gen_random_uuid(),
      assignment_id uuid not null references schaffe.training_assignments (id) on delete cascade,
      person_id uuid not null references schaffe.people (id) on delete cascade,
      assigned_on date not null,
      due_on date not null,
      completed_on date,
      ended_on date, -- left the unit or the company
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique (assignment_id, person_id)
    );
    create index training_records_person on schaffe.training_records (person_id);

    create table schaffe.training_attempts (
      id uuid primary key default gen_random_uuid(),
      training_id uuid not null references schaffe.trainings (id), -- no cascade: results are evidence
      person_id uuid not null references schaffe.people (id) on delete cascade,
      status schaffe.training_attempt_status not null default 'in_progress',
      score numeric(5, 2) check (score between 0 and 100),
      started_at timestamptz not null default now(),
      completed_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint training_attempts_completed_at check ((status = 'in_progress') = (completed_at is null))
    );
    create index training_attempts_person on schaffe.training_attempts (person_id, training_id, started_at desc);
    create index training_attempts_training on schaffe.training_attempts (training_id);

    -- ── backend only ───────────────────────────────────────────────────────

    -- shortcut: courses live in the database, so the backup has them; move the files to object storage when they outgrow it.
    create table app_private.scorm_packages (
      id uuid primary key default gen_random_uuid(),
      training_id uuid not null unique references schaffe.trainings (id) on delete cascade,
      version text not null check (version in ('1.2', '2004')),
      launch_path text not null,
      launch_data text not null default '',
      mastery_score numeric(5, 2),
      created_at timestamptz not null default now()
    );
    create table app_private.scorm_files (
      package_id uuid not null references app_private.scorm_packages (id) on delete cascade,
      path text not null,
      content_type text not null,
      content bytea not null,
      primary key (package_id, path)
    );
    alter table app_private.scorm_files alter column content set storage external; -- fast substring() for range requests

    -- What the course stored (bookmark, answers). Kept out of schaffe and the change log: nobody but the course reads it.
    create table app_private.scorm_states (
      attempt_id uuid primary key references schaffe.training_attempts (id) on delete cascade,
      package_id uuid not null,
      cmi jsonb not null default '{}',
      seq bigint not null default 0
    );
    revoke all on app_private.scorm_packages, app_private.scorm_files, app_private.scorm_states from public;
  `);

  for (const table of TABLES) {
    await knex.raw(`
      create trigger ${table}_set_updated_at before update on schaffe.${table}
        for each row execute function schaffe.set_updated_at();
      create trigger ${table}_audit after insert or update or delete on schaffe.${table}
        for each row execute function audit.log_change('id');
      alter table schaffe.${table} enable row level security;
    `);
  }

  await knex.raw(String.raw`
    -- ── who has to do what ─────────────────────────────────────────────────

    -- Brings the records of one or all assignments in line with the current memberships. Whoever joins later gets as many days as
    -- the assignment gave everybody. A pass since the assignment counts, e.g. from another unit with the same training.
    create function schaffe.sync_training_records(assignment_id uuid default null) returns void
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      #variable_conflict use_column
      declare
        today date := schaffe.effective_now()::date;
      begin
        perform pg_advisory_xact_lock(hashtext('schaffe.training_records'));
        create temporary table training_scope on commit drop as
          with recursive units (assignment_id, unit_id) as (
            select a.id, a.org_unit_id from schaffe.training_assignments a where $1 is null or a.id = $1
            union
            select u.assignment_id, e.child_id from units u
            join schaffe.training_assignments a on a.id = u.assignment_id and a.include_subunits
            join schaffe.org_unit_edges e on e.parent_id = u.unit_id
          )
          select distinct a.id as assignment_id, p.id as person_id, today + (a.due_on - a.assigned_on) as due_on,
            (select min(t.completed_at)::date from schaffe.training_attempts t
              where t.training_id = a.training_id and t.person_id = p.id and t.status = 'passed' and t.completed_at::date >= a.assigned_on) as completed_on
          from units u
          join schaffe.training_assignments a on a.id = u.assignment_id
          join schaffe.memberships m on m.org_unit_id = u.unit_id and schaffe.is_current(m.valid_from, m.valid_to)
          join schaffe.people p on p.id = m.person_id and schaffe.person_status(p.start_date, p.end_date) in ('active', 'leaving');

        insert into schaffe.training_records as r (assignment_id, person_id, assigned_on, due_on, completed_on)
          select s.assignment_id, s.person_id, today, s.due_on, s.completed_on from pg_temp.training_scope s
          on conflict (assignment_id, person_id) do update set ended_on = null,
            completed_on = coalesce(r.completed_on, excluded.completed_on),
            assigned_on = case when r.completed_on is null then excluded.assigned_on else r.assigned_on end,
            due_on = case when r.completed_on is null then excluded.due_on else r.due_on end
          where r.ended_on is not null;
        update schaffe.training_records r set ended_on = today
          where r.ended_on is null and ($1 is null or r.assignment_id = $1)
            and not exists (select 1 from pg_temp.training_scope s where s.assignment_id = r.assignment_id and s.person_id = r.person_id);
        drop table pg_temp.training_scope;
      end $$;

    create function schaffe.training_assignment_changed() returns trigger
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      begin
        if tg_op = 'UPDATE' then
          update schaffe.training_records r set due_on = r.assigned_on + (new.due_on - new.assigned_on)
            where r.assignment_id = new.id and r.completed_on is null;
        end if;
        perform schaffe.sync_training_records(new.id);
        return null;
      end $$;
    create trigger training_assignments_changed after insert or update on schaffe.training_assignments
      for each row execute function schaffe.training_assignment_changed();

    -- What the course reported. A pass is final and completes everything open; a failure stands until a pass.
    create function schaffe.record_training_result(attempt_id uuid, status schaffe.training_attempt_status, score numeric) returns void
      language plpgsql
      set search_path = pg_catalog
      as $$
      declare
        a schaffe.training_attempts;
      begin
        select * into a from schaffe.training_attempts t where t.id = $1 for update;
        if a.status = 'passed' then
          update schaffe.training_attempts t set score = $3 where t.id = $1 and t.score is null and $3 is not null;
          return;
        elsif $2 = 'in_progress' then
          return;
        end if;
        update schaffe.training_attempts t set status = $2, score = $3, completed_at = schaffe.effective_now()
          where t.id = $1 and (t.status, t.score) is distinct from ($2, $3);
        if $2 = 'passed' then
          update schaffe.training_records r set completed_on = schaffe.effective_now()::date
            from schaffe.training_assignments s
            where s.id = r.assignment_id and s.training_id = a.training_id and r.person_id = a.person_id
              and r.completed_on is null and r.ended_on is null;
        end if;
      end $$;
    revoke execute on function schaffe.sync_training_records(uuid),
      schaffe.record_training_result(uuid, schaffe.training_attempt_status, numeric) from public;

    -- ── rights ─────────────────────────────────────────────────────────────

    create policy trainings_read on schaffe.trainings for select to schaffe_employee, schaffe_hr using (true);
    create policy trainings_hr on schaffe.trainings for all to schaffe_hr using (true) with check (true);
    create policy training_assignments_read on schaffe.training_assignments for select to schaffe_employee, schaffe_hr using (true);
    create policy training_assignments_hr on schaffe.training_assignments for all to schaffe_hr using (true) with check (true);
    -- the person, the line managers above them (direct and transitive) and HR; nobody writes through the API
    create policy training_records_read on schaffe.training_records for select to schaffe_employee
      using (person_id = (select schaffe.current_person_id()) or person_id = any ((select schaffe.my_transitive_report_ids())::uuid[]));
    create policy training_records_hr_read on schaffe.training_records for select to schaffe_hr using (true);
    -- attempts and scores: the person and HR, not the managers
    create policy training_attempts_read on schaffe.training_attempts for select to schaffe_employee
      using (person_id = (select schaffe.current_person_id()));
    create policy training_attempts_hr_read on schaffe.training_attempts for select to schaffe_hr using (true);

    drop policy if exists change_log_trainings on audit.change_log;
    create policy change_log_trainings on audit.change_log as restrictive for select to schaffe_employee
      using (table_name not in ('training_records', 'training_attempts') or subject_person_id = (select schaffe.current_person_id()));
    drop policy if exists change_log_trainings_service on audit.change_log;
    create policy change_log_trainings_service on audit.change_log as restrictive for select to schaffe_service
      using (table_name not like 'training%');

    -- ── api ────────────────────────────────────────────────────────────────

    create view api.trainings with (security_invoker = true) as
    select t.id, t.title, t.description, t.package_name, t.package_uploaded_at, t.created_at, t.updated_at
    from schaffe.trainings t;
    comment on view api.trainings is 'Trainings (SCORM courses). Write: HR; the course file through PUT /api/trainings/{id}/package.';

    create view api.training_assignments with (security_invoker = true) as
    select
      a.id, a.training_id, a.org_unit_id, a.include_subunits, a.assigned_on, a.due_on, a.created_at, a.updated_at,
      (select t.title from schaffe.trainings t where t.id = a.training_id) as training_title,
      (select u.name from schaffe.org_units u where u.id = a.org_unit_id) as org_unit_name,
      (select count(*)::int from schaffe.training_records r where r.assignment_id = a.id and r.ended_on is null) as people,
      (select count(*)::int from schaffe.training_records r where r.assignment_id = a.id and r.ended_on is null and r.completed_on is not null) as completed
    from schaffe.training_assignments a; -- single table + scalar subqueries → auto-updatable
    comment on view api.training_assignments is 'Trainings assigned to org units; the counts cover the people the caller may see. Write: HR.';

    create view api.training_records with (security_invoker = true) as
    select
      r.id, r.assignment_id, a.training_id, t.title as training_title, r.person_id, r.assigned_on, r.due_on, r.completed_on,
      case when r.completed_on is not null then 'completed' when r.due_on < current_date then 'past_due' else 'pending' end as status,
      p.display_name as person_name, p.job_title as person_job_title,
      pp.primary_org_unit_id, pp.primary_org_unit_name,
      l.status as attempt_status, l.score,
      t.package_name is not null as has_course
    from schaffe.training_records r
    join schaffe.training_assignments a on a.id = r.assignment_id
    join schaffe.trainings t on t.id = a.training_id
    join schaffe.people p on p.id = r.person_id
    left join lateral (
      select m.org_unit_id as primary_org_unit_id, u.name as primary_org_unit_name
      from schaffe.memberships m join schaffe.org_units u on u.id = m.org_unit_id
      where m.person_id = r.person_id and m.is_primary
      order by schaffe.validity_rank(m.valid_from, m.valid_to), m.valid_from desc limit 1
    ) pp on true
    left join lateral (
      select x.status, x.score from schaffe.training_attempts x
      where x.training_id = a.training_id and x.person_id = r.person_id and x.started_at::date >= a.assigned_on
      order by x.status = 'passed' desc, x.started_at desc limit 1
    ) l on true
    where r.ended_on is null;
    comment on view api.training_records is 'Who has to do which training until when: own ones, those of all reports (direct and transitive), HR all. attempt_status and score: the person and HR only.';

    -- The records behind the dashboard. Managers: their reports, not themselves.
    create function schaffe.training_dashboard_records(org_unit_id uuid) returns setof schaffe.training_records
      language sql stable
      set search_path = pg_catalog
      as $$
        select r.* from schaffe.training_records r
        where ((select schaffe.is_hr()) or r.person_id is distinct from (select schaffe.current_person_id()))
          and ($1 is null or r.person_id in (
            select h.person_id from (
              select distinct on (m.person_id) m.person_id, m.org_unit_id from schaffe.memberships m where m.is_primary
              order by m.person_id, schaffe.validity_rank(m.valid_from, m.valid_to), m.valid_from desc
            ) h where h.org_unit_id in (select schaffe.org_unit_subtree_ids($1))))
      $$;

    create function api.training_compliance(org_unit_id uuid default null)
      returns table (training_id uuid, title text, assigned int, completed int, pending int, past_due int, due_soon int, next_due_on date)
      language sql stable
      set search_path = pg_catalog
      as $$
        select t.id, t.title, count(*)::int,
          (count(*) filter (where r.completed_on is not null))::int,
          (count(*) filter (where r.completed_on is null and r.due_on >= current_date))::int,
          (count(*) filter (where r.completed_on is null and r.due_on < current_date))::int,
          (count(*) filter (where r.completed_on is null and r.due_on between current_date and current_date + 14))::int,
          min(r.due_on) filter (where r.completed_on is null and r.due_on >= current_date)
        from schaffe.training_dashboard_records($1) r
        join schaffe.training_assignments a on a.id = r.assignment_id
        join schaffe.trainings t on t.id = a.training_id
        where r.ended_on is null
        group by t.id, t.title
        order by t.title, t.id
      $$;
    comment on function api.training_compliance(uuid) is 'Per training: how many of the people below the caller (HR: everyone) are done, pending, past due, or due within 14 days; optionally of an org unit and everything below.';

    create function api.training_trend(weeks int default 26, org_unit_id uuid default null, training_id uuid default null)
      returns table (day date, pending int, past_due int)
      language sql stable
      set search_path = pg_catalog
      as $$
        with recs as materialized (
          select r.* from schaffe.training_dashboard_records($2) r
          where $3 is null or r.assignment_id in (select a.id from schaffe.training_assignments a where a.training_id = $3)
        )
        select d.day,
          (count(r.id) filter (where r.due_on >= d.day))::int,
          (count(r.id) filter (where r.due_on < d.day))::int
        from (select current_date - 7 * i as day from generate_series(0, greatest(1, least(coalesce($1, 26), 104))) i) d
        left join recs r on r.assigned_on <= d.day
          and (r.completed_on is null or r.completed_on > d.day) and (r.ended_on is null or r.ended_on > d.day)
        group by d.day
        order by d.day
      $$;
    comment on function api.training_trend(int, uuid, uuid) is 'Open trainings at weekly points up to today, not yet due and past due. Same people as training_compliance.';

    grant select on schaffe.trainings, schaffe.training_assignments, schaffe.training_records, schaffe.training_attempts,
      api.trainings, api.training_assignments, api.training_records to schaffe_employee, schaffe_hr;
    grant insert (title, description), update (title, description), delete on schaffe.trainings, api.trainings to schaffe_hr;
    grant insert (training_id, org_unit_id, include_subunits, due_on), update (include_subunits, due_on), delete
      on schaffe.training_assignments, api.training_assignments to schaffe_hr;
    revoke execute on function api.training_compliance(uuid), api.training_trend(int, uuid, uuid) from public;
    grant execute on function api.training_compliance(uuid), api.training_trend(int, uuid, uuid) to schaffe_employee, schaffe_hr;
  `);
}

/** Deletes all trainings and results. The policies on the change log stay, as do the entries they hide. */
export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    drop function api.training_trend(int, uuid, uuid), api.training_compliance(uuid), schaffe.training_dashboard_records(uuid);
    drop view api.training_records, api.training_assignments, api.trainings;
    drop table app_private.scorm_states, app_private.scorm_files, app_private.scorm_packages;
    drop table schaffe.training_attempts, schaffe.training_records, schaffe.training_assignments, schaffe.trainings;
    drop function schaffe.record_training_result(uuid, schaffe.training_attempt_status, numeric), schaffe.training_assignment_changed(),
      schaffe.sync_training_records(uuid);
    drop type schaffe.training_attempt_status;
  `);
}
