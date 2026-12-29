import type { Knex } from 'knex';

/**
 * Retention periods and erasure of a person, change log included (specs/04-retention-and-erasure.md, RET-1 to RET-4).
 *
 * An erased person stays as an anonymous row ("Erased person") under a new random id with unit, manager and dates: head counts
 * and past states stay correct, and growth talks of others that the person hosted are kept. Everything else about them goes.
 */
const TABLES = ['retention_periods', 'retention_runs', 'erasure_requests'] as const;

/** Transaction-local switch, set only by schaffe.erase_person() and schaffe.apply_retention(). */
const NOT_ERASING = `when (current_setting('schaffe.erasing', true) is distinct from 'on')`;
const guards = (when: string) => `
    drop trigger change_log_append_only on audit.change_log;
    create trigger change_log_append_only before update or delete on audit.change_log
      for each row ${when} execute function audit.prevent_mutation();
    -- open action items can still belong to a former host, which this check rejects on every later update
    drop trigger growth_talk_action_items_check on schaffe.growth_talk_action_items;
    create trigger growth_talk_action_items_check before insert or update on schaffe.growth_talk_action_items
      for each row ${when} execute function schaffe.growth_action_items_check();`;

export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    ${guards(NOT_ERASING)}

    create table schaffe.retention_periods (
      id uuid primary key default gen_random_uuid(),
      kind text not null unique check (kind in ('people', 'growth_talks', 'okrs', 'bonus_goals')),
      months int check (months between 0 and 1200),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    comment on column schaffe.retention_periods.months is
      'Months after the last day (people: after the end of that year). Null = keep; the employer must confirm each period first.';
    insert into schaffe.retention_periods (kind) values ('people'), ('growth_talks'), ('okrs'), ('bonus_goals');

    create table schaffe.retention_runs (
      id uuid primary key default gen_random_uuid(),
      run_on date not null default current_date,
      kind text not null,
      people int not null,
      deleted_rows int not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique (run_on, kind)
    );

    create table schaffe.erasure_requests (
      id uuid primary key default gen_random_uuid(),
      person_id uuid not null, -- no foreign key: the person may be deleted already; the pseudonym after the erasure
      requested_by text not null,
      approved_by text,
      erased_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      check (requested_by <> approved_by),
      check ((approved_by is null) = (erased_at is null))
    );
    create unique index erasure_requests_one_open on schaffe.erasure_requests (person_id) where erased_at is null;
  `);
  for (const table of TABLES) {
    await knex.raw(`
      create trigger ${table}_set_updated_at before update on schaffe.${table}
        for each row execute function schaffe.set_updated_at();
      create trigger ${table}_audit after insert or update or delete on schaffe.${table}
        for each row execute function audit.log_change('id');
      alter table schaffe.${table} enable row level security;
      create policy ${table}_hr_read on schaffe.${table} for select to schaffe_hr using (true);
      grant select on schaffe.${table} to schaffe_hr;
    `);
  }
  await knex.raw(String.raw`
    create policy retention_periods_hr_update on schaffe.retention_periods for update to schaffe_hr using (true) with check (true);
    create policy erasure_requests_hr_withdraw on schaffe.erasure_requests for delete to schaffe_hr using (erased_at is null);
    drop policy if exists change_log_erasure on audit.change_log;
    create policy change_log_erasure on audit.change_log as restrictive for select to schaffe_employee, schaffe_service
      using (table_name <> 'erasure_requests');

    create view api.retention_periods with (security_invoker = true) as
      select kind, months, updated_at from schaffe.retention_periods;
    comment on view api.retention_periods is 'Months to keep each kind of data after somebody left; null = keep. HR only.';
    create view api.retention_runs with (security_invoker = true) as
      select id, run_on, kind, people, deleted_rows from schaffe.retention_runs;
    comment on view api.retention_runs is 'How much the scheduled deletion removed, per day and kind. HR only.';
    create view api.erasure_requests with (security_invoker = true) as
      select r.id, r.person_id, r.requested_by, r.approved_by, r.erased_at, r.created_at,
        -- from the log: also there if the person was deleted already
        (select coalesce(c.new_data, c.old_data) ->> 'display_name' from audit.change_log c
          where c.table_name = 'people' and c.row_id = r.person_id order by c.id desc limit 1) as person_name,
        r.requested_by = schaffe.jwt_claims() ->> 'sub' as is_mine
      from schaffe.erasure_requests r;
    comment on view api.erasure_requests is 'Requests to erase a person, open and carried out. HR only.';
    grant select on api.retention_periods, api.retention_runs, api.erasure_requests to schaffe_hr;
    grant update (months) on schaffe.retention_periods, api.retention_periods to schaffe_hr;
    grant delete on schaffe.erasure_requests, api.erasure_requests to schaffe_hr;

    -- ── change log ────────────────────────────────────────────────────────

    -- A logged row without its personal content. An allowlist, so columns added later are erased by default.
    create function audit.without_content(data jsonb, table_name text, alias uuid) returns jsonb
      language sql immutable
      set search_path = pg_catalog
      as $$
        select case when $2 in ('memberships', 'reporting_lines', 'erasure_requests') then $1 else
          (select jsonb_object_agg(e.key, case when e.key in
              ('id', 'person_id', 'org_unit_id', 'worker_type', 'status', 'start_date', 'end_date', 'created_at', 'updated_at')
              then e.value else 'null' end) from jsonb_each($1) e)
          || case when $2 = 'people' then jsonb_build_object('given_name', 'Erased', 'family_name', 'person', 'display_name', 'Erased person',
              'employee_number', 'erased-' || $3, 'email', 'erased-' || $3 || '@erased.invalid') else '{}' end
        end
      $$;

    -- Rows of a cascading delete have no subject, their earlier entries do: found by row_id.
    create function audit.erase_content(person_id uuid, tables text[], alias uuid default null) returns void
      language sql
      set search_path = pg_catalog
      as $$
        update audit.change_log c set
          old_data = audit.without_content(c.old_data, c.table_name, $3),
          new_data = audit.without_content(c.new_data, c.table_name, $3)
        where ($2 is null or c.table_name = any ($2))
          and (c.subject_person_id = $1 or (c.subject_person_id is null
            and c.table_name in ('growth_talk_action_items', 'okr_key_results', 'okr_shares', 'goal_key_results', 'goal_shares')
            and c.row_id in (select s.row_id from audit.change_log s where s.subject_person_id = $1)))
      $$;

    -- ── erasure ───────────────────────────────────────────────────────────

    -- Returns the pseudonym. Not callable through the API: see api.erase_person().
    -- shortcut: scans the whole change log once or twice per person, fine up to some million entries; then store the ids of all people of an entry in an indexed column.
    create function schaffe.erase_person(person_id uuid) returns uuid
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      #variable_conflict use_column
      declare
        v_id uuid := $1;
        v_alias uuid := gen_random_uuid();
        v_email text := 'erased-' || v_alias || '@erased.invalid';
        v_claims text := coalesce(current_setting('request.jwt.claims', true), '');
        v_emails text[];
        e text;
      begin
        -- every address the person had, except those that now belong to somebody else
        select coalesce(array_agg(a.email), '{}') into v_emails from (
          select lower(d.data ->> 'email') as email
          from audit.change_log c cross join lateral (values (c.old_data), (c.new_data)) d (data)
          where c.table_name = 'people' and c.row_id = v_id
          union select lower(p.email::text) from schaffe.people p where p.id = v_id
        ) a where a.email is not null and not exists (select 1 from schaffe.people p where p.id <> v_id and lower(p.email::text) = a.email);

        -- without claims the triggers treat the changes as internal; the log still names the caller
        if v_claims <> '' then
          perform set_config('schaffe.actor', coalesce(v_claims::jsonb ->> 'sub', ''), true),
            set_config('schaffe.actor_email', coalesce(v_claims::jsonb ->> 'email', ''), true);
        end if;
        perform set_config('request.jwt.claims', '', true), set_config('schaffe.erasing', 'on', true);

        insert into schaffe.people (id, employee_number, given_name, family_name, email, worker_type, start_date, end_date, created_at)
          select v_alias, 'erased-' || v_alias, 'Erased', 'person', v_email, p.worker_type, p.start_date, p.end_date, p.created_at
          from schaffe.people p where p.id = v_id;
        if found then
          update schaffe.memberships set person_id = v_alias where person_id = v_id;
          update schaffe.reporting_lines set person_id = case person_id when v_id then v_alias else person_id end,
            manager_id = case manager_id when v_id then v_alias else manager_id end where v_id in (person_id, manager_id);
          update schaffe.growth_talk_series set host_id = v_alias where host_id = v_id;
          update schaffe.growth_talks set host_id = v_alias where host_id = v_id;
          update schaffe.growth_talk_action_items set owner_id = v_alias where owner_id = v_id;
          delete from schaffe.people where id = v_id; -- the rest goes by cascade
        end if;
        delete from app_private.sessions where person_id = v_id or lower(email) = any (v_emails);
        delete from app_private.role_grants where lower(email::text) = any (v_emails);
        update app_private.role_grants set granted_by = v_email::public.citext where lower(granted_by::text) = any (v_emails);
        update schaffe.positions set contact_email = v_email where lower(contact_email) = any (v_emails);
        update schaffe.erasure_requests set person_id = case person_id when v_id then v_alias else person_id end,
          requested_by = case requested_by when v_id::text then v_alias::text else requested_by end,
          approved_by = case approved_by when v_id::text then v_alias::text else approved_by end
          where person_id = v_id or v_id::text in (requested_by, approved_by);

        perform audit.erase_content(v_id, null, v_alias);
        update audit.change_log c set
          row_id = case c.row_id when v_id then v_alias else c.row_id end,
          subject_person_id = case c.subject_person_id when v_id then v_alias else c.subject_person_id end,
          actor_email = case when c.actor_email is not null and (c.actor_sub = v_id::text or lower(c.actor_email) = any (v_emails)) then v_email else c.actor_email end,
          actor_sub = case when c.actor_sub = v_id::text or lower(c.actor_email) = any (v_emails) then v_alias::text else c.actor_sub end,
          old_data = replace(c.old_data::text, v_id::text, v_alias::text)::jsonb,
          new_data = replace(c.new_data::text, v_id::text, v_alias::text)::jsonb
        where v_id in (c.row_id, c.subject_person_id) or c.actor_sub = v_id::text or lower(c.actor_email) = any (v_emails)
          or strpos(c.old_data::text, v_id::text) > 0 or strpos(c.new_data::text, v_id::text) > 0;
        -- as a complete value, e.g. role_grants.granted_by or positions.contact_email ('***=': literal, not a pattern)
        foreach e in array v_emails loop
          e := to_json(e)::text;
          update audit.change_log c set
            old_data = regexp_replace(c.old_data::text, '***=' || e, to_json(v_email)::text, 'gi')::jsonb,
            new_data = regexp_replace(c.new_data::text, '***=' || e, to_json(v_email)::text, 'gi')::jsonb
          where strpos(lower(c.old_data::text), e) > 0 or strpos(lower(c.new_data::text), e) > 0;
        end loop;
        -- entries of this transaction that only swapped the id say nothing, and would end the history of the person
        delete from audit.change_log c where c.txid = txid_current() and ((c.table_name = 'people' and c.row_id = v_alias and c.operation <> 'UPDATE')
          or (c.operation = 'UPDATE' and c.old_data - 'updated_at' = c.new_data - 'updated_at'));

        perform set_config('schaffe.erasing', '', true), set_config('request.jwt.claims', v_claims, true);
        return v_alias;
      end $$;

    create function schaffe.check_erasable(person_id uuid) returns void
      language plpgsql
      set search_path = pg_catalog
      as $$
      declare
        p schaffe.people;
      begin
        select * into p from schaffe.people x where x.id = $1;
        if found and (p.end_date is null or p.end_date >= current_date) then
          raise exception 'only people who have left can be erased' using errcode = '22023';
        elsif p.email::text like 'erased-%@erased.invalid' then
          raise exception 'this person is erased already' using errcode = '22023';
        elsif p.id is null and not exists (select 1 from audit.change_log c where c.table_name = 'people' and c.row_id = $1) then
          raise exception 'person not found' using errcode = '22023';
        end if;
      end $$;

    create function api.request_erasure(person_id uuid) returns void
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      begin
        perform schaffe.check_erasable($1);
        insert into schaffe.erasure_requests (person_id, requested_by) values ($1, schaffe.jwt_claims() ->> 'sub');
      end $$;
    comment on function api.request_erasure(uuid) is 'HR asks to erase a person who has left, or was deleted; another HR user must carry it out with erase_person.';

    create function api.erase_person(person_id uuid) returns void
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      declare
        v_sub text := schaffe.jwt_claims() ->> 'sub';
        r schaffe.erasure_requests;
      begin
        select * into r from schaffe.erasure_requests x where x.person_id = $1 and x.erased_at is null for update;
        if not found then
          raise exception 'no open erasure request for this person' using errcode = '22023';
        elsif v_sub is null or r.requested_by = v_sub then
          raise exception 'a second person from HR must approve the erasure' using errcode = '42501';
        end if;
        perform schaffe.check_erasable($1);
        update schaffe.erasure_requests set approved_by = v_sub, erased_at = now() where id = r.id;
        perform schaffe.erase_person($1);
      end $$;
    comment on function api.erase_person(uuid) is 'Erases a person for good, change log included. HR only, and not the one who requested it.';

    -- ── scheduled deletion ────────────────────────────────────────────────

    -- A changed period counts from the next day, to leave time to correct a mistake.
    create function schaffe.retention_due() returns table (kind text, person_id uuid)
      language sql stable
      set search_path = pg_catalog
      as $$
        select r.kind, p.id from schaffe.retention_periods r join schaffe.people p on p.end_date < current_date
        where r.months is not null and r.updated_at < now() - interval '1 day'
          and case r.kind when 'people' then make_date(extract(year from p.end_date)::int + 1, 1, 1) else p.end_date + 1 end
            + make_interval(months => r.months) <= current_date
          and case r.kind
            when 'people' then p.email::text not like 'erased-%@erased.invalid'
            when 'growth_talks' then exists (select 1 from schaffe.growth_talks t where t.person_id = p.id)
              or exists (select 1 from schaffe.growth_talk_series s where s.person_id = p.id)
              or exists (select 1 from schaffe.growth_talk_private_notes n where n.author_id = p.id)
            when 'okrs' then exists (select 1 from schaffe.okrs o where o.owner_person_id = p.id)
            when 'bonus_goals' then exists (select 1 from schaffe.bonus_goals b where b.person_id = p.id)
              or exists (select 1 from schaffe.bonus_goal_limits l where l.person_id = p.id)
          end
      $$;

    -- Deletes one kind of data of one person if it is due, with the log entries' content, and counts it in retention_runs.
    create function schaffe.apply_retention(kind text, person_id uuid) returns void
      language plpgsql
      set search_path = pg_catalog
      as $$
      #variable_conflict use_column
      declare
        v_rows int := 1;
        n int;
      begin
        perform 1 from schaffe.people p where p.id = $2 for update; -- several backends may run this
        if not exists (select 1 from schaffe.retention_due() d where d.kind = $1 and d.person_id = $2) then
          return;
        end if;
        perform set_config('schaffe.actor', 'service:retention', true);
        if $1 = 'people' then
          perform schaffe.erase_person($2);
        elsif $1 = 'growth_talks' then
          delete from schaffe.growth_talk_private_notes where author_id = $2;
          get diagnostics v_rows = row_count;
          delete from schaffe.growth_talks where person_id = $2;
          get diagnostics n = row_count;
          v_rows := v_rows + n;
          delete from schaffe.growth_talk_series where person_id = $2;
          get diagnostics n = row_count;
          v_rows := v_rows + n;
        elsif $1 = 'okrs' then
          delete from schaffe.okrs where owner_person_id = $2;
          get diagnostics v_rows = row_count;
        elsif $1 = 'bonus_goals' then
          delete from schaffe.bonus_goals where person_id = $2;
          get diagnostics v_rows = row_count;
          delete from schaffe.bonus_goal_limits where person_id = $2;
          get diagnostics n = row_count;
          v_rows := v_rows + n;
        end if;
        if $1 <> 'people' then
          perform set_config('schaffe.erasing', 'on', true);
          perform audit.erase_content($2, case $1
            when 'growth_talks' then array['growth_talk_series', 'growth_talks', 'growth_talk_action_items']
            when 'okrs' then array['okrs', 'okr_key_results', 'okr_shares', 'goals', 'goal_key_results', 'goal_shares']
            else array['bonus_goals', 'bonus_goal_limits'] end);
          perform set_config('schaffe.erasing', '', true);
        end if;
        insert into schaffe.retention_runs as r (kind, people, deleted_rows) values ($1, 1, v_rows)
          on conflict (run_on, kind) do update set people = r.people + 1, deleted_rows = r.deleted_rows + excluded.deleted_rows;
      end $$;

    revoke execute on function audit.without_content(jsonb, text, uuid), audit.erase_content(uuid, text[], uuid), schaffe.erase_person(uuid),
      schaffe.check_erasable(uuid), schaffe.retention_due(), schaffe.apply_retention(text, uuid), api.request_erasure(uuid), api.erase_person(uuid) from public;
    grant execute on function api.request_erasure(uuid), api.erase_person(uuid) to schaffe_hr;
  `);
}

/** What was erased stays erased. */
export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    drop function api.erase_person(uuid), api.request_erasure(uuid), schaffe.apply_retention(text, uuid), schaffe.retention_due(),
      schaffe.check_erasable(uuid), schaffe.erase_person(uuid), audit.erase_content(uuid, text[], uuid), audit.without_content(jsonb, text, uuid);
    drop view api.erasure_requests, api.retention_runs, api.retention_periods;
    drop table ${TABLES.map((t) => `schaffe.${t}`).join(', ')};
    -- the policy change_log_erasure stays, as do the entries it hides
    ${guards('')}
  `);
}
