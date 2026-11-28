import type { Knex } from 'knex';

/**
 * Milestone 2 — growth talks (docs/00_implementation_plan.md §10).
 *
 * Tables (kollege): growth_talk_templates, growth_talk_series, growth_talks, growth_talk_action_items,
 * growth_talk_private_notes. Visibility is enforced in the database:
 *   - RLS: content rows only for the person, the host, the person's current solid manager and HR
 *     (private notes: only the author). kollege_service reads metadata only — enforced with column-level
 *     grants on the base tables (it cannot even reference prep/notes/summary/mood/details) and the
 *     content-free views api.growth_talks_meta / api.growth_talk_action_items_meta.
 *   - BEFORE INSERT/UPDATE trigger on growth_talks rejects column changes the caller's relation to the talk
 *     does not permit (SQLSTATE 42501).
 *   - The audit change log keeps growth talk rows away from everyone but HR and the actor, and never stores
 *     the body of private notes.
 * Skip-level managers see metadata only through api.growth_talk_coverage / api.growth_talk_stats.
 */

export const GROWTH_TABLES = [
  'growth_talk_templates',
  'growth_talk_series',
  'growth_talks',
  'growth_talk_action_items',
  'growth_talk_private_notes',
] as const;

/** Columns of kollege.growth_talks that kollege_service may read (everything except the content). */
const TALK_META_COLUMNS = [
  'id', 'series_id', 'person_id', 'host_id', 'template_id', 'title', 'scheduled_at', 'duration_minutes', 'status',
  'completed_at', 'person_ack_at', 'created_at', 'updated_at',
];
/** Columns of kollege.growth_talk_action_items that kollege_service may read (no `details`). */
const ACTION_ITEM_META_COLUMNS = [
  'id', 'talk_id', 'owner_id', 'title', 'due_date', 'status', 'done_at', 'carried_over_from_id', 'created_at', 'updated_at',
];

export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    create type kollege.growth_cadence as enum ('monthly', 'bimonthly', 'quarterly', 'semiannual', 'annual');
    create type kollege.growth_talk_status as enum ('scheduled', 'completed', 'cancelled', 'missed');
    create type kollege.growth_action_item_status as enum ('open', 'done', 'dropped');

    -- ── caller helpers ─────────────────────────────────────────────────────

    -- JWT sub as person id (null for service:… subs and direct DB sessions)
    create function kollege.current_person_id() returns uuid
      language sql stable
      set search_path = pg_catalog
      as $$
        select case when (kollege.jwt_claims() ->> 'sub') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then (kollege.jwt_claims() ->> 'sub')::uuid end
      $$;

    -- Request role: the JWT role (also correct inside security definer functions), else the current role.
    create function kollege.request_role() returns text
      language sql stable
      set search_path = pg_catalog
      as $$ select coalesce(kollege.jwt_claims() ->> 'role', current_user::text) $$;

    create function kollege.is_hr() returns boolean
      language sql stable
      set search_path = pg_catalog
      as $$ select kollege.request_role() = 'kollege_hr' $$;

    -- Direct DB sessions (mock seed, migrations) and trusted internal code paths (security definer functions
    -- of this migration set kollege.growth_trusted for their own statements) skip the column checks.
    create function kollege.growth_trusted() returns boolean
      language sql stable
      set search_path = pg_catalog
      as $$ select kollege.jwt_claims() is null or coalesce(current_setting('kollege.growth_trusted', true), '') = 'on' $$;

    -- The mock seed inserts complete histories itself (direct sessions only).
    create function kollege.growth_recurrence_disabled() returns boolean
      language sql stable
      set search_path = pg_catalog
      as $$ select kollege.jwt_claims() is null and coalesce(current_setting('kollege.skip_growth_recurrence', true), '') = 'on' $$;

    create function kollege.solid_manager_of(person_id uuid) returns uuid
      language sql stable security definer
      set search_path = pg_catalog
      as $$
        select r.manager_id from kollege.reporting_lines r
        where r.person_id = $1 and r.line_type = 'solid' and kollege.is_current(r.valid_from, r.valid_to)
        limit 1
      $$;

    create function kollege.is_solid_manager_of(manager_id uuid, person_id uuid) returns boolean
      language sql stable security definer
      set search_path = pg_catalog
      as $$
        select $1 is not null and exists (
          select 1 from kollege.reporting_lines r
          where r.person_id = $2 and r.manager_id = $1 and r.line_type = 'solid' and kollege.is_current(r.valid_from, r.valid_to)
        )
      $$;

    -- Relation of the caller to a talk of (person, host): person | host | manager (current solid manager of the
    -- person) | hr | null. Invoker rights → kollege.is_hr() sees the real role.
    create function kollege.growth_talk_relation(person_id uuid, host_id uuid) returns text
      language sql stable
      set search_path = pg_catalog
      as $$
        select case
          when kollege.current_person_id() = $1 then 'person'
          when kollege.current_person_id() = $2 then 'host'
          when kollege.is_solid_manager_of(kollege.current_person_id(), $1) then 'manager'
          when kollege.is_hr() then 'hr'
        end
      $$;

    create function kollege.cadence_interval(cadence kollege.growth_cadence) returns interval
      language sql immutable
      set search_path = pg_catalog
      as $$
        select case $1
          when 'monthly' then interval '1 month'
          when 'bimonthly' then interval '2 months'
          when 'quarterly' then interval '3 months'
          when 'semiannual' then interval '6 months'
          when 'annual' then interval '12 months'
        end
      $$;

    -- prev + k × cadence (smallest k ≥ 1 that is after not_before), moved to the same weekday (±3 days) and
    -- the same local time (Europe/Berlin).
    create function kollege.next_growth_occurrence(prev timestamptz, cadence kollege.growth_cadence, not_before timestamptz)
      returns timestamptz
      language plpgsql stable
      set search_path = pg_catalog
      as $$
      declare
        local_prev timestamp := prev at time zone 'Europe/Berlin';
        candidate timestamp;
        k int := 1;
      begin
        loop
          candidate := local_prev + k * kollege.cadence_interval(cadence);
          candidate := candidate + ((((extract(isodow from local_prev)::int - extract(isodow from candidate)::int) + 10) % 7) - 3) * interval '1 day';
          exit when (candidate at time zone 'Europe/Berlin') > not_before or k >= 600;
          k := k + 1;
        end loop;
        return candidate at time zone 'Europe/Berlin';
      end $$;

    -- sections: [{ key, title, prompt?, owner: person|host|shared }], keys unique
    create function kollege.valid_growth_template_sections(sections jsonb) returns boolean
      language sql immutable
      set search_path = pg_catalog
      as $$
        select jsonb_typeof($1) = 'array'
          and not exists (
            select 1 from jsonb_array_elements($1) s
            where jsonb_typeof(s) <> 'object'
               or jsonb_typeof(s -> 'key') is distinct from 'string'
               or not ((s ->> 'key') ~ '^[a-z][a-z0-9_]*$')
               or jsonb_typeof(s -> 'title') is distinct from 'string'
               or coalesce(jsonb_typeof(s -> 'prompt'), 'null') not in ('string', 'null')
               or coalesce(s ->> 'owner', '') not in ('person', 'host', 'shared')
          )
          and (select count(distinct s ->> 'key') = count(*) from jsonb_array_elements($1) s)
      $$;

    -- section key → text
    create function kollege.valid_growth_text_map(doc jsonb) returns boolean
      language sql immutable
      set search_path = pg_catalog
      as $$
        select jsonb_typeof($1) = 'object'
          and not exists (select 1 from jsonb_each($1) e where jsonb_typeof(e.value) not in ('string', 'null'))
      $$;

    -- ── tables ─────────────────────────────────────────────────────────────

    create table kollege.growth_talk_templates (
      id uuid primary key default gen_random_uuid(),
      name text not null unique check (btrim(name) <> ''),
      description text,
      sections jsonb not null default '[]' check (kollege.valid_growth_template_sections(sections)),
      is_default boolean not null default false,
      archived boolean not null default false,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint growth_talk_templates_default_not_archived check (not (is_default and archived))
    );
    create unique index growth_talk_templates_one_default on kollege.growth_talk_templates (is_default) where is_default;

    create table kollege.growth_talk_series (
      id uuid primary key default gen_random_uuid(),
      person_id uuid not null references kollege.people (id) on delete cascade,
      host_id uuid not null references kollege.people (id) on delete cascade,
      template_id uuid not null references kollege.growth_talk_templates (id),
      cadence kollege.growth_cadence not null default 'quarterly',
      starts_on date not null default current_date,
      ends_on date,
      preferred_duration_minutes int not null default 45 check (preferred_duration_minutes between 5 and 480),
      active boolean not null default true,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint growth_talk_series_not_self check (person_id <> host_id),
      constraint growth_talk_series_valid_range check (ends_on is null or ends_on >= starts_on)
    );
    create unique index growth_talk_series_one_active on kollege.growth_talk_series (person_id, template_id) where active;
    create index growth_talk_series_person on kollege.growth_talk_series (person_id);
    create index growth_talk_series_host on kollege.growth_talk_series (host_id);

    create table kollege.growth_talks (
      id uuid primary key default gen_random_uuid(),
      series_id uuid references kollege.growth_talk_series (id) on delete set null,
      person_id uuid not null references kollege.people (id) on delete cascade,
      host_id uuid not null references kollege.people (id) on delete cascade,
      template_id uuid not null references kollege.growth_talk_templates (id),
      title text not null check (btrim(title) <> ''),
      scheduled_at timestamptz not null,
      duration_minutes int not null default 45 check (duration_minutes between 5 and 480),
      status kollege.growth_talk_status not null default 'scheduled',
      completed_at timestamptz,
      person_prep jsonb not null default '{}' check (kollege.valid_growth_text_map(person_prep)),
      host_prep jsonb not null default '{}' check (kollege.valid_growth_text_map(host_prep)),
      shared_notes jsonb not null default '{}' check (kollege.valid_growth_text_map(shared_notes)),
      summary text,
      mood smallint check (mood between 1 and 5),
      person_ack_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint growth_talks_not_self check (person_id <> host_id),
      constraint growth_talks_completed_at check ((status = 'completed') = (completed_at is not null))
    );
    create index growth_talks_person on kollege.growth_talks (person_id, scheduled_at desc);
    create index growth_talks_host on kollege.growth_talks (host_id, scheduled_at desc);
    create index growth_talks_series on kollege.growth_talks (series_id, scheduled_at);
    create index growth_talks_scheduled on kollege.growth_talks (scheduled_at) where status = 'scheduled';

    create table kollege.growth_talk_action_items (
      id uuid primary key default gen_random_uuid(),
      talk_id uuid not null references kollege.growth_talks (id) on delete cascade,
      owner_id uuid not null default kollege.current_person_id() references kollege.people (id) on delete cascade,
      title text not null check (btrim(title) <> ''),
      details text,
      due_date date,
      status kollege.growth_action_item_status not null default 'open',
      done_at timestamptz,
      carried_over_from_id uuid references kollege.growth_talk_action_items (id) on delete set null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint growth_talk_action_items_done_at check ((status = 'open') = (done_at is null))
    );
    create index growth_talk_action_items_talk on kollege.growth_talk_action_items (talk_id);
    create index growth_talk_action_items_owner on kollege.growth_talk_action_items (owner_id) where status = 'open';
    create unique index growth_talk_action_items_carried_once on kollege.growth_talk_action_items (talk_id, carried_over_from_id)
      where carried_over_from_id is not null;
    create index growth_talk_action_items_carried_from on kollege.growth_talk_action_items (carried_over_from_id);

    create table kollege.growth_talk_private_notes (
      id uuid primary key default gen_random_uuid(),
      talk_id uuid not null references kollege.growth_talks (id) on delete cascade,
      author_id uuid not null default kollege.current_person_id() references kollege.people (id) on delete cascade,
      body text not null default '',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    create index growth_talk_private_notes_talk on kollege.growth_talk_private_notes (talk_id, author_id);
  `);

  for (const table of GROWTH_TABLES) {
    await knex.raw(`
      create trigger ${table}_set_updated_at before update on kollege.${table}
        for each row execute function kollege.set_updated_at();
      create trigger ${table}_audit after insert or update or delete on kollege.${table}
        for each row execute function audit.log_change('id');
      alter table kollege.${table} enable row level security;
    `);
  }

  await knex.raw(String.raw`
    -- relation of the caller to a talk by id (bypasses RLS: used inside policies of the child tables)
    create function kollege.growth_talk_relation_of(talk_id uuid) returns text
      language sql stable security definer
      set search_path = pg_catalog
      as $$ select kollege.growth_talk_relation(t.person_id, t.host_id) from kollege.growth_talks t where t.id = $1 $$;

    -- ── column permissions on growth_talks (BEFORE INSERT OR UPDATE) ───────

    create function kollege.growth_talks_check_permissions() returns trigger
      language plpgsql
      set search_path = pg_catalog
      as $$
      declare
        rel text;
        changed text[];
        allowed text[];
        denied text[];
      begin
        -- completed_at follows status
        if new.status = 'completed' and new.completed_at is null then
          new.completed_at := kollege.effective_now();
        elsif new.status <> 'completed' then
          new.completed_at := null;
        end if;

        if kollege.growth_trusted() then
          return new;
        end if;

        if tg_op = 'INSERT' then
          rel := kollege.growth_talk_relation(new.person_id, new.host_id);
          -- metadata is checked by the RLS insert policy; content must start empty unless the relation may write it
          changed := array_remove(array[
            case when new.person_prep <> '{}' then 'person_prep' end,
            case when new.host_prep <> '{}' then 'host_prep' end,
            case when new.shared_notes <> '{}' then 'shared_notes' end,
            case when new.summary is not null then 'summary' end,
            case when new.mood is not null then 'mood' end,
            case when new.person_ack_at is not null then 'person_ack_at' end,
            case when new.status <> 'scheduled' then 'status' end
          ], null);
        else
          rel := kollege.growth_talk_relation(old.person_id, old.host_id);
          select coalesce(array_agg(n.key order by n.key), '{}') into changed
          from jsonb_each(to_jsonb(new)) n
          where n.key <> 'updated_at' and n.value is distinct from (to_jsonb(old) -> n.key);
        end if;

        allowed := case rel
          when 'person' then array['person_prep', 'shared_notes', 'mood', 'person_ack_at']
          when 'host' then array['host_prep', 'shared_notes', 'summary', 'status', 'completed_at', 'scheduled_at', 'duration_minutes', 'title']
          when 'manager' then array['status', 'completed_at', 'scheduled_at', 'duration_minutes', 'title', 'host_id']
          when 'hr' then array['status', 'completed_at', 'scheduled_at', 'duration_minutes', 'title', 'host_id']
          else array[]::text[]
        end;
        select coalesce(array_agg(c order by c), '{}') into denied from unnest(changed) c where c <> all (allowed);
        if cardinality(denied) > 0 then
          raise exception 'not allowed to change % of this growth talk (your relation: %)',
              array_to_string(denied, ', '), coalesce(rel, 'none')
            using errcode = '42501',
                  hint = 'person: person_prep, shared_notes, mood, person_ack_at; host: host_prep, shared_notes, summary, '
                      || 'status, scheduled_at, duration_minutes, title; manager/HR: status, scheduled_at, duration_minutes, title, host_id.';
        end if;
        return new;
      end $$;
    create trigger growth_talks_check_permissions before insert or update on kollege.growth_talks
      for each row execute function kollege.growth_talks_check_permissions();

    -- ── recurrence ─────────────────────────────────────────────────────────

    -- Creates the next talk of a series (copies the open action items of from_talk) at the next occurrence after
    -- prev_at that lies in the future. Returns the new talk id (null if the series is inactive or has ended).
    create function kollege.create_next_growth_talk(series_id uuid, prev_at timestamptz, from_talk_id uuid)
      returns uuid
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      declare
        s kollege.growth_talk_series;
        next_at timestamptz;
        next_id uuid;
        prev_trusted text := coalesce(current_setting('kollege.growth_trusted', true), '');
      begin
        select * into s from kollege.growth_talk_series g where g.id = $1;
        if not found or not s.active then
          return null;
        end if;
        if prev_at is null then
          -- (re)activated series without talks: starts_on 10:00, or next Monday 10:00 if that has passed
          next_at := (s.starts_on + time '10:00') at time zone 'Europe/Berlin';
          if next_at <= kollege.effective_now() then
            next_at := ((date_trunc('week', (kollege.effective_now() at time zone 'Europe/Berlin')::date) + interval '7 days')::date
              + time '10:00') at time zone 'Europe/Berlin';
          end if;
        else
          next_at := kollege.next_growth_occurrence(prev_at, s.cadence, kollege.effective_now());
        end if;
        if s.ends_on is not null and (next_at at time zone 'Europe/Berlin')::date > s.ends_on then
          return null;
        end if;

        perform set_config('kollege.growth_trusted', 'on', true);
        insert into kollege.growth_talks (series_id, person_id, host_id, template_id, title, scheduled_at, duration_minutes)
        select s.id, s.person_id, s.host_id, s.template_id, tpl.name, next_at, s.preferred_duration_minutes
        from kollege.growth_talk_templates tpl where tpl.id = s.template_id
        returning id into next_id;
        if from_talk_id is not null then
          insert into kollege.growth_talk_action_items (talk_id, owner_id, title, details, due_date, status, carried_over_from_id)
          select next_id, a.owner_id, a.title, a.details, a.due_date, 'open', a.id
          from kollege.growth_talk_action_items a
          where a.talk_id = from_talk_id and a.status = 'open'
          order by a.created_at, a.id;
        end if;
        perform set_config('kollege.growth_trusted', prev_trusted, true);
        return next_id;
      end $$;

    create function kollege.growth_talks_recurrence() returns trigger
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      begin
        if new.series_id is null or old.status <> 'scheduled' or new.status = 'scheduled' or kollege.growth_recurrence_disabled() then
          return null;
        end if;
        if exists (
          select 1 from kollege.growth_talks t
          where t.series_id = new.series_id and t.status = 'scheduled' and t.id <> new.id and t.scheduled_at > new.scheduled_at
        ) then
          return null;
        end if;
        perform kollege.create_next_growth_talk(new.series_id, new.scheduled_at, new.id);
        return null;
      end $$;
    create trigger growth_talks_recurrence after update of status on kollege.growth_talks
      for each row execute function kollege.growth_talks_recurrence();

    -- New series → first talk at starts_on 10:00 Europe/Berlin. Deactivated → future scheduled talks are
    -- cancelled. Reactivated without a scheduled talk → next occurrence. New host → moves the scheduled talks.
    create function kollege.growth_series_changed() returns trigger
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      declare
        prev_trusted text := coalesce(current_setting('kollege.growth_trusted', true), '');
        last_at timestamptz;
      begin
        if kollege.growth_recurrence_disabled() then
          return null;
        end if;
        if tg_op = 'INSERT' then
          if new.active then
            perform set_config('kollege.growth_trusted', 'on', true);
            insert into kollege.growth_talks (series_id, person_id, host_id, template_id, title, scheduled_at, duration_minutes)
            select new.id, new.person_id, new.host_id, new.template_id, tpl.name,
              (new.starts_on + time '10:00') at time zone 'Europe/Berlin', new.preferred_duration_minutes
            from kollege.growth_talk_templates tpl where tpl.id = new.template_id;
            perform set_config('kollege.growth_trusted', prev_trusted, true);
          end if;
          return null;
        end if;

        perform set_config('kollege.growth_trusted', 'on', true);
        if old.active and not new.active then
          update kollege.growth_talks t set status = 'cancelled'
          where t.series_id = new.id and t.status = 'scheduled' and t.scheduled_at > kollege.effective_now();
        elsif new.active and not old.active
          and not exists (select 1 from kollege.growth_talks t where t.series_id = new.id and t.status = 'scheduled') then
          select max(t.scheduled_at) into last_at from kollege.growth_talks t where t.series_id = new.id;
          perform kollege.create_next_growth_talk(new.id, last_at, null);
        end if;
        if new.host_id <> old.host_id then
          update kollege.growth_talks t set host_id = new.host_id
          where t.series_id = new.id and t.status = 'scheduled' and t.person_id <> new.host_id;
        end if;
        perform set_config('kollege.growth_trusted', prev_trusted, true);
        return null;
      end $$;
    create trigger growth_talk_series_changed after insert or update of active, host_id on kollege.growth_talk_series
      for each row execute function kollege.growth_series_changed();

    -- ── action items ──────────────────────────────────────────────────────

    create function kollege.growth_action_items_check() returns trigger
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      declare
        t kollege.growth_talks;
      begin
        if new.status = 'open' then
          new.done_at := null;
        elsif new.done_at is null or (tg_op = 'UPDATE' and old.status = 'open') then
          new.done_at := kollege.effective_now();
        end if;
        if tg_op = 'UPDATE' and new.talk_id <> old.talk_id and not kollege.growth_trusted() then
          raise exception 'action items cannot be moved to another talk' using errcode = '42501';
        end if;
        select * into t from kollege.growth_talks g where g.id = new.talk_id;
        if new.owner_id is null or new.owner_id not in (t.person_id, t.host_id) then
          raise exception 'the owner of an action item must be the person or the host of the talk'
            using errcode = '23514';
        end if;
        return new;
      end $$;
    create trigger growth_talk_action_items_check before insert or update on kollege.growth_talk_action_items
      for each row execute function kollege.growth_action_items_check();

    -- A carried-over item is the same commitment: edits propagate along the carried_over_from chain (both ways).
    create function kollege.growth_action_items_propagate() returns trigger
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      declare
        prev_trusted text := coalesce(current_setting('kollege.growth_trusted', true), '');
      begin
        perform set_config('kollege.growth_trusted', 'on', true);
        -- two statements (not one OR) so that both use an index
        if new.carried_over_from_id is not null then
          update kollege.growth_talk_action_items a
          set status = new.status, done_at = new.done_at, title = new.title, details = new.details,
              due_date = new.due_date, owner_id = new.owner_id
          where a.id = new.carried_over_from_id
            and (a.status, a.done_at, a.title, a.details, a.due_date, a.owner_id)
                is distinct from (new.status, new.done_at, new.title, new.details, new.due_date, new.owner_id);
        end if;
        update kollege.growth_talk_action_items a
        set status = new.status, done_at = new.done_at, title = new.title, details = new.details,
            due_date = new.due_date, owner_id = new.owner_id
        where a.carried_over_from_id = new.id
          and (a.status, a.done_at, a.title, a.details, a.due_date, a.owner_id)
              is distinct from (new.status, new.done_at, new.title, new.details, new.due_date, new.owner_id);
        perform set_config('kollege.growth_trusted', prev_trusted, true);
        return null;
      end $$;
    create trigger growth_talk_action_items_propagate
      after update of status, title, details, due_date, owner_id on kollege.growth_talk_action_items
      for each row execute function kollege.growth_action_items_propagate();

    create function kollege.growth_private_notes_check() returns trigger
      language plpgsql
      set search_path = pg_catalog
      as $$
      begin
        if new.author_id <> old.author_id or new.talk_id <> old.talk_id then
          raise exception 'author and talk of a private note cannot be changed' using errcode = '42501';
        end if;
        return new;
      end $$;
    create trigger growth_talk_private_notes_check before update on kollege.growth_talk_private_notes
      for each row execute function kollege.growth_private_notes_check();

    -- ── RLS ───────────────────────────────────────────────────────────────

    create policy growth_talk_templates_read on kollege.growth_talk_templates for select
      to kollege_employee, kollege_hr, kollege_service using (true);
    create policy growth_talk_templates_hr_insert on kollege.growth_talk_templates for insert to kollege_hr with check (true);
    create policy growth_talk_templates_hr_update on kollege.growth_talk_templates for update to kollege_hr using (true) with check (true);
    create policy growth_talk_templates_hr_delete on kollege.growth_talk_templates for delete to kollege_hr using (true);

    create policy growth_talk_series_read on kollege.growth_talk_series for select to kollege_employee
      using (person_id = kollege.current_person_id() or host_id = kollege.current_person_id()
             or kollege.is_solid_manager_of(kollege.current_person_id(), person_id));
    create policy growth_talk_series_read_all on kollege.growth_talk_series for select to kollege_hr, kollege_service using (true);
    create policy growth_talk_series_manager_insert on kollege.growth_talk_series for insert to kollege_employee
      with check (kollege.is_solid_manager_of(kollege.current_person_id(), person_id));
    create policy growth_talk_series_manager_update on kollege.growth_talk_series for update to kollege_employee
      using (kollege.is_solid_manager_of(kollege.current_person_id(), person_id))
      with check (kollege.is_solid_manager_of(kollege.current_person_id(), person_id));
    create policy growth_talk_series_hr_insert on kollege.growth_talk_series for insert to kollege_hr with check (true);
    create policy growth_talk_series_hr_update on kollege.growth_talk_series for update to kollege_hr using (true) with check (true);
    create policy growth_talk_series_hr_delete on kollege.growth_talk_series for delete to kollege_hr using (true);

    create policy growth_talks_read on kollege.growth_talks for select to kollege_employee
      using (kollege.growth_talk_relation(person_id, host_id) is not null);
    create policy growth_talks_read_all on kollege.growth_talks for select to kollege_hr, kollege_service using (true);
    create policy growth_talks_insert on kollege.growth_talks for insert to kollege_employee
      with check (host_id = kollege.current_person_id() or kollege.is_solid_manager_of(kollege.current_person_id(), person_id));
    create policy growth_talks_hr_insert on kollege.growth_talks for insert to kollege_hr with check (true);
    create policy growth_talks_update on kollege.growth_talks for update to kollege_employee, kollege_hr
      using (kollege.growth_talk_relation(person_id, host_id) is not null)
      with check (kollege.growth_talk_relation(person_id, host_id) is not null);
    create policy growth_talks_hr_delete on kollege.growth_talks for delete to kollege_hr using (true);

    create policy growth_talk_action_items_read on kollege.growth_talk_action_items for select to kollege_employee
      using (kollege.growth_talk_relation_of(talk_id) is not null);
    create policy growth_talk_action_items_read_all on kollege.growth_talk_action_items for select
      to kollege_hr, kollege_service using (true);
    create policy growth_talk_action_items_insert on kollege.growth_talk_action_items for insert to kollege_employee, kollege_hr
      with check (kollege.growth_talk_relation_of(talk_id) = 'host'
                  or (kollege.growth_talk_relation_of(talk_id) = 'person' and owner_id = kollege.current_person_id()));
    create policy growth_talk_action_items_update on kollege.growth_talk_action_items for update to kollege_employee, kollege_hr
      using (kollege.growth_talk_relation_of(talk_id) = 'host'
             or (kollege.growth_talk_relation_of(talk_id) = 'person' and owner_id = kollege.current_person_id()))
      with check (kollege.growth_talk_relation_of(talk_id) = 'host'
                  or (kollege.growth_talk_relation_of(talk_id) = 'person' and owner_id = kollege.current_person_id()));
    create policy growth_talk_action_items_delete on kollege.growth_talk_action_items for delete to kollege_employee, kollege_hr
      using (kollege.growth_talk_relation_of(talk_id) = 'host'
             or (kollege.growth_talk_relation_of(talk_id) = 'person' and owner_id = kollege.current_person_id()));

    -- private notes: the author only (HR and the service role get no policy at all for other people's notes)
    create policy growth_talk_private_notes_own_read on kollege.growth_talk_private_notes for select to kollege_employee, kollege_hr
      using (author_id = kollege.current_person_id());
    create policy growth_talk_private_notes_own_insert on kollege.growth_talk_private_notes for insert to kollege_employee, kollege_hr
      with check (author_id = kollege.current_person_id()
                  and kollege.growth_talk_relation_of(talk_id) in ('person', 'host', 'manager'));
    create policy growth_talk_private_notes_own_update on kollege.growth_talk_private_notes for update to kollege_employee, kollege_hr
      using (author_id = kollege.current_person_id()) with check (author_id = kollege.current_person_id());
    create policy growth_talk_private_notes_own_delete on kollege.growth_talk_private_notes for delete to kollege_employee, kollege_hr
      using (author_id = kollege.current_person_id());

    -- ── base table grants ─────────────────────────────────────────────────

    grant select on kollege.growth_talk_templates, kollege.growth_talk_series to kollege_employee, kollege_hr, kollege_service;
    grant insert, update, delete on kollege.growth_talk_templates to kollege_hr;
    grant insert, update, delete on kollege.growth_talk_series to kollege_employee, kollege_hr;
    grant select, insert, update, delete on kollege.growth_talks, kollege.growth_talk_action_items,
      kollege.growth_talk_private_notes to kollege_employee, kollege_hr;
    grant select (${TALK_META_COLUMNS.join(', ')}) on kollege.growth_talks to kollege_service;
    grant select (${ACTION_ITEM_META_COLUMNS.join(', ')}) on kollege.growth_talk_action_items to kollege_service;

    -- ── audit: redact private notes, subject person of action items, restrict growth rows ─────────

    create or replace function audit.log_change() returns trigger
      language plpgsql security definer set search_path = pg_catalog
      as $$
      declare
        claims jsonb := kollege.jwt_claims();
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

        -- private notes: never store the text
        if tg_table_name = 'growth_talk_private_notes' then
          v_old := case when v_old is not null then jsonb_set(v_old, '{body}', '{"redacted": true}') end;
          v_new := case when v_new is not null then jsonb_set(v_new, '{body}', '{"redacted": true}') end;
        end if;

        insert into audit.change_log (
          occurred_at, actor_sub, actor_email, table_name, row_id, operation,
          old_data, new_data, changed_fields, subject_person_id, subject_org_unit_id
        ) values (
          kollege.effective_now(),
          coalesce(
            claims ->> 'sub',
            nullif(current_setting('kollege.actor', true), ''),
            case when claims ->> 'role' is not null then 'role:' || (claims ->> 'role') end,
            'db:' || session_user
          ),
          coalesce(claims ->> 'email', nullif(current_setting('kollege.actor_email', true), '')),
          tg_table_name,
          (v_row ->> v_id_col)::uuid,
          tg_op,
          v_old,
          v_new,
          v_changed,
          case tg_table_name
            when 'people' then (v_row ->> 'id')::uuid
            when 'growth_talk_action_items' then (select t.person_id from kollege.growth_talks t where t.id = (v_row ->> 'talk_id')::uuid)
            when 'growth_talk_private_notes' then null
            else (v_row ->> 'person_id')::uuid
          end,
          case tg_table_name
            when 'org_units' then (v_row ->> 'id')::uuid
            when 'org_unit_edges' then (v_row ->> 'child_id')::uuid
            else (v_row ->> 'org_unit_id')::uuid
          end
        );
        return null;
      end $$;

    -- Growth talk rows of the change log contain talk content: visible to HR (except private notes) and to
    -- the actor of the change; never to the service role. Everything else stays readable for all roles.
    alter table audit.change_log enable row level security;
    create policy change_log_read on audit.change_log for select to kollege_employee, kollege_service
      using (table_name not like 'growth\_talk%' or actor_sub = kollege.current_person_id()::text);
    create policy change_log_hr_read on audit.change_log for select to kollege_hr
      using (table_name <> 'growth_talk_private_notes' or actor_sub = kollege.current_person_id()::text);

    -- ── visibility scope of coverage / stats ──────────────────────────────

    -- Current people (active|leaving, no contractors) whose growth talk metadata the caller may see:
    -- HR and the service role → everyone; others → their solid reports at any depth (depth 1 = direct).
    -- org_unit_id: people whose current primary membership is in that unit's subtree.
    create function kollege.growth_scope(org_unit_id uuid default null)
      returns table (person_id uuid, depth int)
      language sql stable security definer
      set search_path = pg_catalog
      as $$
        with recursive below (id, depth) as (
          select r.person_id, 1
          from kollege.reporting_lines r
          where r.manager_id = kollege.current_person_id() and r.line_type = 'solid' and kollege.is_current(r.valid_from, r.valid_to)
          union all
          select r.person_id, b.depth + 1
          from below b
          join kollege.reporting_lines r on r.manager_id = b.id and r.line_type = 'solid' and kollege.is_current(r.valid_from, r.valid_to)
          where b.depth < 64
        ),
        reports as (select id, min(depth)::int as depth from below group by id),
        sees_all as (select kollege.request_role() in ('kollege_hr', 'kollege_service') as yes),
        units as (select kollege.org_unit_subtree_ids($1) as id where $1 is not null)
        select p.id, rp.depth
        from kollege.people p
        cross join sees_all
        left join reports rp on rp.id = p.id
        where kollege.person_status(p.start_date, p.end_date) in ('active', 'leaving')
          and p.worker_type <> 'contractor'
          and (sees_all.yes or rp.id is not null)
          and ($1 is null or exists (
            select 1 from kollege.memberships m
            where m.person_id = p.id and m.is_primary and kollege.is_current(m.valid_from, m.valid_to)
              and m.org_unit_id in (select id from units)))
      $$;
  `);

  // ── api views ──────────────────────────────────────────────────────────
  await knex.raw(String.raw`
    create view api.growth_talk_templates with (security_invoker = true) as
    select t.id, t.name, t.description, t.sections, t.is_default, t.archived, t.created_at, t.updated_at
    from kollege.growth_talk_templates t;

    create view api.growth_talk_series with (security_invoker = true) as
    select
      s.id, s.person_id, s.host_id, s.template_id, s.cadence, s.starts_on, s.ends_on, s.preferred_duration_minutes,
      s.active, s.created_at, s.updated_at,
      (select p.display_name from kollege.people p where p.id = s.person_id) as person_name,
      (select p.display_name from kollege.people p where p.id = s.host_id) as host_name,
      (select tpl.name from kollege.growth_talk_templates tpl where tpl.id = s.template_id) as template_name,
      (select t.id from kollege.growth_talks t where t.series_id = s.id and t.status = 'scheduled'
        order by t.scheduled_at, t.id limit 1) as next_talk_id,
      (select min(t.scheduled_at) from kollege.growth_talks t where t.series_id = s.id and t.status = 'scheduled') as next_scheduled_at,
      (select max(t.completed_at) from kollege.growth_talks t where t.series_id = s.id and t.status = 'completed') as last_completed_at
    from kollege.growth_talk_series s; -- single table + scalar subqueries → auto-updatable

    create view api.growth_talks with (security_invoker = true) as
    select
      t.id, t.series_id, t.person_id, t.host_id, t.template_id, t.title, t.scheduled_at, t.duration_minutes, t.status,
      t.completed_at,
      case when r.rel = 'person' or now() >= t.scheduled_at - interval '3 days' then t.person_prep end as person_prep,
      case when r.rel = 'host' or now() >= t.scheduled_at - interval '3 days' then t.host_prep end as host_prep,
      t.shared_notes, t.summary, t.mood, t.person_ack_at, t.created_at, t.updated_at,
      p.display_name as person_name,
      p.job_title as person_job_title,
      h.display_name as host_name,
      tpl.name as template_name,
      s.cadence,
      (t.status = 'scheduled' and t.scheduled_at < now() - interval '14 days') as is_overdue,
      (select count(*)::int from kollege.growth_talk_action_items a where a.talk_id = t.id and a.status = 'open') as open_action_items,
      r.rel as my_relation,
      t.scheduled_at - interval '3 days' as prep_shared_at
    from kollege.growth_talks t
    cross join lateral (select kollege.growth_talk_relation(t.person_id, t.host_id) as rel) r
    join kollege.people p on p.id = t.person_id
    join kollege.people h on h.id = t.host_id
    join kollege.growth_talk_templates tpl on tpl.id = t.template_id
    left join kollege.growth_talk_series s on s.id = t.series_id;

    -- Content-free view (the only talk view kollege_service can read).
    create view api.growth_talks_meta with (security_invoker = true) as
    select
      t.id, t.series_id, t.person_id, t.host_id, t.template_id, t.title, t.scheduled_at, t.duration_minutes, t.status,
      t.completed_at, t.person_ack_at, t.created_at, t.updated_at,
      p.display_name as person_name,
      p.job_title as person_job_title,
      h.display_name as host_name,
      tpl.name as template_name,
      s.cadence,
      (t.status = 'scheduled' and t.scheduled_at < now() - interval '14 days') as is_overdue,
      (select count(*)::int from kollege.growth_talk_action_items a where a.talk_id = t.id and a.status = 'open') as open_action_items
    from kollege.growth_talks t
    join kollege.people p on p.id = t.person_id
    join kollege.people h on h.id = t.host_id
    join kollege.growth_talk_templates tpl on tpl.id = t.template_id
    left join kollege.growth_talk_series s on s.id = t.series_id;

    create view api.growth_talk_action_items with (security_invoker = true) as
    select
      a.id, a.talk_id, a.owner_id, a.title, a.details, a.due_date, a.status, a.done_at, a.carried_over_from_id,
      a.created_at, a.updated_at,
      (select p.display_name from kollege.people p where p.id = a.owner_id) as owner_name,
      (select t.scheduled_at from kollege.growth_talks t where t.id = a.talk_id) as talk_scheduled_at,
      (select t.person_id from kollege.growth_talks t where t.id = a.talk_id) as person_id,
      (select t.host_id from kollege.growth_talks t where t.id = a.talk_id) as host_id
    from kollege.growth_talk_action_items a;

    -- Without details (readable by kollege_service).
    create view api.growth_talk_action_items_meta with (security_invoker = true) as
    select
      a.id, a.talk_id, a.owner_id, a.title, a.due_date, a.status, a.done_at, a.carried_over_from_id,
      a.created_at, a.updated_at,
      (select p.display_name from kollege.people p where p.id = a.owner_id) as owner_name,
      (select t.scheduled_at from kollege.growth_talks t where t.id = a.talk_id) as talk_scheduled_at,
      (select t.person_id from kollege.growth_talks t where t.id = a.talk_id) as person_id,
      (select t.host_id from kollege.growth_talks t where t.id = a.talk_id) as host_id
    from kollege.growth_talk_action_items a;

    create view api.growth_talk_private_notes with (security_invoker = true) as
    select n.id, n.talk_id, n.author_id, n.body, n.created_at, n.updated_at
    from kollege.growth_talk_private_notes n;

    comment on view api.growth_talk_templates is 'Growth talk templates (ordered sections with owner person|host|shared). Write: HR.';
    comment on view api.growth_talk_series is 'Recurring growth talk series (person, host, cadence) with next/last talk.';
    comment on view api.growth_talks is 'Growth talks visible to the caller (person, host, current solid manager, HR) incl. content; prep is shared 3 days before the talk.';
    comment on view api.growth_talks_meta is 'Growth talks without any content (dates, status, host, cadence) — the service role view.';
    comment on view api.growth_talk_action_items is 'Action items of the growth talks visible to the caller.';
    comment on view api.growth_talk_action_items_meta is 'Action items without details — the service role view.';
    comment on view api.growth_talk_private_notes is 'The caller''s own private notes on growth talks (nobody else can read them).';

    -- api.growth_talks masks prep columns → not auto-updatable; INSTEAD OF writes the base table with the
    -- caller's rights (RLS + column check). Only columns whose view value changed are written.
    create function kollege.growth_talks_view_write() returns trigger
      language plpgsql
      set search_path = pg_catalog
      as $$
      declare
        v_id uuid;
      begin
        if tg_op = 'INSERT' then
          insert into kollege.growth_talks (id, series_id, person_id, host_id, template_id, title, scheduled_at, duration_minutes,
            status, person_prep, host_prep, shared_notes, summary, mood, person_ack_at)
          values (
            coalesce(new.id, gen_random_uuid()), new.series_id, new.person_id, coalesce(new.host_id, kollege.current_person_id()),
            coalesce(new.template_id, (select tpl.id from kollege.growth_talk_templates tpl where tpl.is_default)),
            coalesce(new.title, (select tpl.name from kollege.growth_talk_templates tpl
              where tpl.id = coalesce(new.template_id, (select d.id from kollege.growth_talk_templates d where d.is_default)))),
            new.scheduled_at, coalesce(new.duration_minutes, 45), coalesce(new.status, 'scheduled'),
            coalesce(new.person_prep, '{}'), coalesce(new.host_prep, '{}'), coalesce(new.shared_notes, '{}'),
            new.summary, new.mood, new.person_ack_at)
          returning id into v_id;
          select * into new from api.growth_talks v where v.id = v_id;
          return new;
        elsif tg_op = 'UPDATE' then
          update kollege.growth_talks t set
            series_id = case when new.series_id is distinct from old.series_id then new.series_id else t.series_id end,
            person_id = case when new.person_id is distinct from old.person_id then new.person_id else t.person_id end,
            host_id = case when new.host_id is distinct from old.host_id then new.host_id else t.host_id end,
            template_id = case when new.template_id is distinct from old.template_id then new.template_id else t.template_id end,
            title = case when new.title is distinct from old.title then new.title else t.title end,
            scheduled_at = case when new.scheduled_at is distinct from old.scheduled_at then new.scheduled_at else t.scheduled_at end,
            duration_minutes = case when new.duration_minutes is distinct from old.duration_minutes then new.duration_minutes else t.duration_minutes end,
            status = case when new.status is distinct from old.status then new.status else t.status end,
            completed_at = case when new.completed_at is distinct from old.completed_at then new.completed_at else t.completed_at end,
            person_prep = case when new.person_prep is distinct from old.person_prep then coalesce(new.person_prep, '{}') else t.person_prep end,
            host_prep = case when new.host_prep is distinct from old.host_prep then coalesce(new.host_prep, '{}') else t.host_prep end,
            shared_notes = case when new.shared_notes is distinct from old.shared_notes then coalesce(new.shared_notes, '{}') else t.shared_notes end,
            summary = case when new.summary is distinct from old.summary then new.summary else t.summary end,
            mood = case when new.mood is distinct from old.mood then new.mood else t.mood end,
            person_ack_at = case when new.person_ack_at is distinct from old.person_ack_at then new.person_ack_at else t.person_ack_at end
          where t.id = old.id;
          if not found then
            return null;
          end if;
          select * into new from api.growth_talks v where v.id = old.id;
          return new;
        else
          delete from kollege.growth_talks t where t.id = old.id;
          if not found then
            return null;
          end if;
          return old;
        end if;
      end $$;
    create trigger growth_talks_write instead of insert or update or delete on api.growth_talks
      for each row execute function kollege.growth_talks_view_write();
  `);

  // ── api functions ─────────────────────────────────────────────────────
  await knex.raw(String.raw`
    create function api.growth_talk_coverage(org_unit_id uuid default null)
      returns table (
        person_id uuid, display_name text, job_title text, primary_org_unit_id uuid, primary_org_unit_name text,
        manager_id uuid, manager_name text, cadence kollege.growth_cadence, last_completed_at timestamptz,
        next_scheduled_at timestamptz, next_talk_id uuid, host_id uuid, host_name text, is_overdue boolean,
        days_since_last int, has_series boolean, depth int
      )
      language sql stable security definer
      set search_path = pg_catalog
      as $$
        select
          p.id, p.display_name, p.job_title, pm.org_unit_id, pm.org_unit_name,
          mgr.id, mgr.display_name,
          ser.cadence,
          lc.completed_at,
          nx.scheduled_at, nx.id,
          coalesce(nx.host_id, ser.host_id), hp.display_name,
          coalesce(nx.scheduled_at < now() - interval '14 days', false),
          (current_date - (lc.completed_at at time zone 'Europe/Berlin')::date)::int,
          ser.id is not null,
          sc.depth
        from kollege.growth_scope(growth_talk_coverage.org_unit_id) sc
        join kollege.people p on p.id = sc.person_id
        left join lateral (
          select m.org_unit_id, u.name as org_unit_name from kollege.memberships m join kollege.org_units u on u.id = m.org_unit_id
          where m.person_id = p.id and m.is_primary
          order by kollege.validity_rank(m.valid_from, m.valid_to), m.valid_from desc limit 1
        ) pm on true
        left join lateral (
          select mp.id, mp.display_name from kollege.reporting_lines r join kollege.people mp on mp.id = r.manager_id
          where r.person_id = p.id and r.line_type = 'solid' and kollege.is_current(r.valid_from, r.valid_to) limit 1
        ) mgr on true
        left join lateral (
          select s.id, s.cadence, s.host_id from kollege.growth_talk_series s
          where s.person_id = p.id and s.active
          order by kollege.cadence_interval(s.cadence), s.created_at limit 1
        ) ser on true
        left join lateral (
          select max(t.completed_at) as completed_at from kollege.growth_talks t where t.person_id = p.id and t.status = 'completed'
        ) lc on true
        left join lateral (
          select t.id, t.scheduled_at, t.host_id from kollege.growth_talks t
          where t.person_id = p.id and t.status = 'scheduled'
          order by t.scheduled_at limit 1
        ) nx on true
        left join kollege.people hp on hp.id = coalesce(nx.host_id, ser.host_id)
        order by sc.depth nulls last, p.family_name, p.given_name
      $$;
    comment on function api.growth_talk_coverage(uuid) is 'Growth talk coverage (metadata only) of the current people visible to the caller: HR/service → all, others → their solid reports at any depth.';

    create function api.growth_talk_stats(months int default 12, org_unit_id uuid default null)
      returns table (month date, completed int, cancelled int, missed int, scheduled int, avg_mood numeric)
      language sql stable security definer
      set search_path = pg_catalog
      as $$
        with points as (
          select m::date as month
          from generate_series(
            date_trunc('month', current_date) - make_interval(months => greatest(1, least(coalesce(growth_talk_stats.months, 12), 120)) - 1),
            date_trunc('month', current_date),
            interval '1 month'
          ) m
        ),
        talks as (
          select date_trunc('month', t.scheduled_at at time zone 'Europe/Berlin')::date as month, t.status, t.mood
          from kollege.growth_talks t
          where t.person_id in (select sc.person_id from kollege.growth_scope(growth_talk_stats.org_unit_id) sc)
            and t.scheduled_at >= (select min(month) from points)::timestamp at time zone 'Europe/Berlin'
        ),
        agg as (
          select pt.month,
            count(t.status) filter (where t.status = 'completed')::int as completed,
            count(t.status) filter (where t.status = 'cancelled')::int as cancelled,
            count(t.status) filter (where t.status = 'missed')::int as missed,
            count(t.status) filter (where t.status = 'scheduled')::int as scheduled,
            avg(t.mood) filter (where t.status = 'completed') as avg_mood,
            count(t.mood) filter (where t.status = 'completed') as moods
          from points pt left join talks t on t.month = pt.month
          group by pt.month
        )
        select a.month, a.completed, a.cancelled, a.missed, a.scheduled,
          case
            when kollege.request_role() = 'kollege_service' then null
            when kollege.request_role() <> 'kollege_hr' and a.moods < 3 then null
            else round(a.avg_mood, 2)
          end
        from agg a
        order by a.month
      $$;
    comment on function api.growth_talk_stats(int, uuid) is 'Monthly growth talk counts by status (month of scheduled_at, Europe/Berlin) and average mood over the coverage scope.';

    create function api.start_growth_series(
      person_id uuid, cadence kollege.growth_cadence, template_id uuid default null, starts_on date default null, host_id uuid default null
    ) returns api.growth_talk_series
      language plpgsql volatile
      set search_path = pg_catalog
      as $$
      #variable_conflict use_variable
      declare
        v_template uuid;
        v_host uuid;
        v_start date;
        v_id uuid;
        result api.growth_talk_series;
      begin
        if not (kollege.is_hr() or kollege.is_solid_manager_of(kollege.current_person_id(), start_growth_series.person_id)) then
          raise exception 'only the current solid manager of the person or HR can start a growth series'
            using errcode = '42501';
        end if;
        v_template := coalesce(start_growth_series.template_id,
          (select tpl.id from kollege.growth_talk_templates tpl where tpl.is_default and not tpl.archived limit 1));
        if v_template is null then
          raise exception 'no default growth talk template' using errcode = '22023';
        end if;
        v_host := coalesce(start_growth_series.host_id, kollege.solid_manager_of(start_growth_series.person_id));
        if v_host is null then
          raise exception 'the person has no current solid manager — pass host_id' using errcode = '22023';
        end if;
        v_start := coalesce(start_growth_series.starts_on, (date_trunc('week', current_date) + interval '7 days')::date);
        insert into kollege.growth_talk_series (person_id, host_id, template_id, cadence, starts_on)
        values (start_growth_series.person_id, v_host, v_template, start_growth_series.cadence, v_start)
        returning id into v_id;
        select * into result from api.growth_talk_series s where s.id = v_id;
        return result;
      end $$;
    comment on function api.start_growth_series(uuid, kollege.growth_cadence, uuid, date, uuid) is 'Start a growth talk series (current solid manager or HR). Defaults: default template, next Monday, current solid manager as host. Creates the first talk.';

    create function api.complete_growth_talk(talk_id uuid, summary text default null) returns uuid
      language plpgsql volatile
      set search_path = pg_catalog
      as $$
      #variable_conflict use_variable
      declare
        t kollege.growth_talks;
        next_id uuid;
      begin
        select * into t from kollege.growth_talks g where g.id = complete_growth_talk.talk_id;
        if not found then
          raise exception 'growth talk % not found', complete_growth_talk.talk_id using errcode = 'P0002';
        end if;
        if t.status <> 'scheduled' then
          raise exception 'growth talk is already %', t.status using errcode = '22023';
        end if;
        update kollege.growth_talks g
        set status = 'completed', summary = coalesce(complete_growth_talk.summary, g.summary)
        where g.id = t.id;
        select g.id into next_id from kollege.growth_talks g
        where g.series_id = t.series_id and g.status = 'scheduled' and g.scheduled_at > t.scheduled_at
        order by g.scheduled_at limit 1;
        return next_id;
      end $$;
    comment on function api.complete_growth_talk(uuid, text) is 'Complete a growth talk (host; manager/HR without summary). Returns the id of the next talk of the series.';

    create function api.set_growth_talk_section(talk_id uuid, field text, section_key text, body text) returns jsonb
      language plpgsql volatile
      set search_path = pg_catalog
      as $$
      declare
        result jsonb;
      begin
        if field not in ('person_prep', 'host_prep', 'shared_notes') then
          raise exception 'field must be person_prep, host_prep or shared_notes' using errcode = '22023';
        end if;
        execute format(
          'update kollege.growth_talks g set %1$I = case when $1 is null then g.%1$I - $2 else jsonb_set(g.%1$I, array[$2], to_jsonb($1)) end
           where g.id = $3 returning g.%1$I', field)
          into result using body, section_key, talk_id;
        if result is null then
          raise exception 'growth talk % not found', talk_id using errcode = 'P0002';
        end if;
        return result;
      end $$;
    comment on function api.set_growth_talk_section(uuid, text, text, text) is 'Set (or with body = null remove) one section of person_prep / host_prep / shared_notes without overwriting the other sections. Same permissions as PATCH.';

    create function api.mark_missed_talks() returns int
      language plpgsql volatile security definer
      set search_path = pg_catalog
      as $$
      declare
        n int;
        prev_trusted text := coalesce(current_setting('kollege.growth_trusted', true), '');
      begin
        if kollege.request_role() not in ('kollege_hr', 'kollege_service') then
          raise exception 'only HR or the service role can mark missed growth talks' using errcode = '42501';
        end if;
        perform set_config('kollege.growth_trusted', 'on', true);
        update kollege.growth_talks t set status = 'missed'
        where t.status = 'scheduled' and t.scheduled_at < now() - interval '14 days';
        get diagnostics n = row_count;
        perform set_config('kollege.growth_trusted', prev_trusted, true);
        return n;
      end $$;
    comment on function api.mark_missed_talks() is 'Flip scheduled talks more than 14 days in the past to missed (HR/service). Returns the number of talks.';

    -- ── api grants ────────────────────────────────────────────────────────
    grant select on api.growth_talk_templates, api.growth_talk_series, api.growth_talks_meta, api.growth_talk_action_items_meta
      to kollege_employee, kollege_hr, kollege_service;
    grant select on api.growth_talks, api.growth_talk_action_items, api.growth_talk_private_notes to kollege_employee, kollege_hr;
    grant insert, update, delete on api.growth_talk_templates to kollege_hr;
    grant insert, update, delete on api.growth_talk_series, api.growth_talks, api.growth_talk_action_items,
      api.growth_talk_private_notes to kollege_employee, kollege_hr;

    revoke execute on function api.growth_talk_coverage(uuid), api.growth_talk_stats(int, uuid),
      api.start_growth_series(uuid, kollege.growth_cadence, uuid, date, uuid), api.complete_growth_talk(uuid, text),
      api.set_growth_talk_section(uuid, text, text, text), api.mark_missed_talks() from public;
    grant execute on function api.growth_talk_coverage(uuid), api.growth_talk_stats(int, uuid)
      to kollege_employee, kollege_hr, kollege_service;
    grant execute on function api.start_growth_series(uuid, kollege.growth_cadence, uuid, date, uuid), api.complete_growth_talk(uuid, text),
      api.set_growth_talk_section(uuid, text, text, text) to kollege_employee, kollege_hr;
    grant execute on function api.mark_missed_talks() to kollege_hr, kollege_service;
    grant usage on type kollege.growth_cadence, kollege.growth_talk_status, kollege.growth_action_item_status
      to kollege_employee, kollege_hr, kollege_service;
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    drop function if exists api.growth_talk_coverage(uuid), api.growth_talk_stats(int, uuid),
      api.start_growth_series(uuid, kollege.growth_cadence, uuid, date, uuid), api.complete_growth_talk(uuid, text),
      api.set_growth_talk_section(uuid, text, text, text), api.mark_missed_talks();
    drop view if exists api.growth_talk_private_notes, api.growth_talk_action_items_meta, api.growth_talk_action_items,
      api.growth_talks_meta, api.growth_talks, api.growth_talk_series, api.growth_talk_templates;

    drop policy if exists change_log_read on audit.change_log;
    drop policy if exists change_log_hr_read on audit.change_log;
    alter table audit.change_log disable row level security;

    drop table if exists kollege.growth_talk_private_notes, kollege.growth_talk_action_items, kollege.growth_talks,
      kollege.growth_talk_series, kollege.growth_talk_templates cascade;
    drop function if exists kollege.growth_scope(uuid), kollege.growth_talks_view_write(), kollege.growth_private_notes_check(),
      kollege.growth_action_items_propagate(), kollege.growth_action_items_check(), kollege.growth_series_changed(),
      kollege.growth_talks_recurrence(), kollege.create_next_growth_talk(uuid, timestamptz, uuid),
      kollege.growth_talks_check_permissions(), kollege.growth_talk_relation_of(uuid), kollege.valid_growth_text_map(jsonb),
      kollege.valid_growth_template_sections(jsonb), kollege.next_growth_occurrence(timestamptz, kollege.growth_cadence, timestamptz),
      kollege.cadence_interval(kollege.growth_cadence), kollege.growth_talk_relation(uuid, uuid),
      kollege.is_solid_manager_of(uuid, uuid), kollege.solid_manager_of(uuid), kollege.growth_recurrence_disabled(),
      kollege.growth_trusted(), kollege.is_hr(), kollege.request_role(), kollege.current_person_id();
    drop type if exists kollege.growth_action_item_status, kollege.growth_talk_status, kollege.growth_cadence;

    -- restore the milestone-1 audit trigger function
    create or replace function audit.log_change() returns trigger
      language plpgsql security definer set search_path = pg_catalog
      as $$
      declare
        claims jsonb := kollege.jwt_claims();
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
            return null;
          end if;
        end if;
        insert into audit.change_log (
          occurred_at, actor_sub, actor_email, table_name, row_id, operation,
          old_data, new_data, changed_fields, subject_person_id, subject_org_unit_id
        ) values (
          kollege.effective_now(),
          coalesce(
            claims ->> 'sub',
            nullif(current_setting('kollege.actor', true), ''),
            case when claims ->> 'role' is not null then 'role:' || (claims ->> 'role') end,
            'db:' || session_user
          ),
          coalesce(claims ->> 'email', nullif(current_setting('kollege.actor_email', true), '')),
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
  `);
}
