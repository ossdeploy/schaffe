import type { Knex } from 'knex';

export const KOLLEGE_TABLES = [
  'people',
  'org_units',
  'org_unit_edges',
  'memberships',
  'reporting_lines',
  'attribute_definitions',
  'person_attributes',
] as const;

/** Base tables (schema kollege), constraints, DAG / reporting cycle prevention, RLS. */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    create table kollege.people (
      id uuid primary key default gen_random_uuid(),
      employee_number text not null unique,
      given_name text not null check (btrim(given_name) <> ''),
      family_name text not null check (btrim(family_name) <> ''),
      display_name text generated always as (given_name || ' ' || family_name) stored,
      email citext not null unique check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
      phone text,
      job_title text,
      worker_type kollege.worker_type not null default 'employee',
      contractor_company text,
      location text,
      country_code char(2) check (country_code ~ '^[A-Z]{2}$'),
      timezone text,
      start_date date not null,
      end_date date,
      end_reason text,
      avatar_url text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint people_end_after_start check (end_date is null or end_date >= start_date)
    );
    create index people_display_name_trgm on kollege.people using gin (lower(display_name) gin_trgm_ops);
    create index people_email_trgm on kollege.people using gin (lower(email::text) gin_trgm_ops);
    create index people_job_title_trgm on kollege.people using gin (lower(job_title) gin_trgm_ops);
    create index people_family_name on kollege.people (family_name, given_name);
    create index people_start_date on kollege.people (start_date);
    create index people_end_date on kollege.people (end_date);

    create table kollege.org_units (
      id uuid primary key default gen_random_uuid(),
      code text not null unique check (code ~ '^[A-Z0-9][A-Z0-9-]*$'),
      name text not null check (btrim(name) <> ''),
      kind kollege.org_unit_kind not null,
      description text,
      cost_center text,
      valid_from date not null default current_date,
      valid_to date,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint org_units_valid_range check (valid_to is null or valid_to >= valid_from)
    );
    create index org_units_name_trgm on kollege.org_units using gin (lower(name) gin_trgm_ops);

    create table kollege.org_unit_edges (
      parent_id uuid not null references kollege.org_units (id) on delete cascade,
      child_id uuid not null references kollege.org_units (id) on delete cascade,
      edge_type kollege.org_edge_type not null default 'primary',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      primary key (parent_id, child_id),
      constraint org_unit_edges_no_self_loop check (parent_id <> child_id)
    );
    create unique index org_unit_edges_one_primary_parent on kollege.org_unit_edges (child_id) where edge_type = 'primary';
    create index org_unit_edges_child on kollege.org_unit_edges (child_id);

    -- DAG: the new parent must not be reachable from the child.
    create function kollege.prevent_org_unit_cycle() returns trigger
      language plpgsql security definer set search_path = pg_catalog
      as $$
      begin
        perform pg_advisory_xact_lock(hashtext('kollege.org_unit_edges'));
        if exists (
          with recursive descendants (id) as (
            select new.child_id
            union
            select e.child_id
            from kollege.org_unit_edges e
            join descendants d on e.parent_id = d.id
          )
          select 1 from descendants where id = new.parent_id
        ) then
          raise exception 'org unit edge % -> % would create a cycle', new.parent_id, new.child_id
            using errcode = '23514', hint = 'Org units form a DAG: a unit cannot become its own ancestor.';
        end if;
        return new;
      end $$;
    create trigger org_unit_edges_prevent_cycle
      before insert or update of parent_id, child_id on kollege.org_unit_edges
      for each row execute function kollege.prevent_org_unit_cycle();

    create table kollege.memberships (
      id uuid primary key default gen_random_uuid(),
      person_id uuid not null references kollege.people (id) on delete cascade,
      org_unit_id uuid not null references kollege.org_units (id) on delete cascade,
      role kollege.membership_role not null default 'member',
      is_primary boolean not null default false,
      allocation_percent int not null default 100 check (allocation_percent between 0 and 100),
      valid_from date not null default current_date,
      valid_to date,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint memberships_valid_range check (valid_to is null or valid_to >= valid_from),
      -- at most one primary membership per person at any point in time
      constraint memberships_one_primary exclude using gist (
        person_id with =, daterange(valid_from, valid_to, '[]') with &&
      ) where (is_primary)
    );
    create unique index memberships_one_open_per_unit on kollege.memberships (person_id, org_unit_id) where valid_to is null;
    create index memberships_person on kollege.memberships (person_id);
    create index memberships_org_unit on kollege.memberships (org_unit_id);

    create table kollege.reporting_lines (
      id uuid primary key default gen_random_uuid(),
      person_id uuid not null references kollege.people (id) on delete cascade,
      manager_id uuid not null references kollege.people (id) on delete cascade,
      line_type kollege.reporting_line_type not null default 'solid',
      valid_from date not null default current_date,
      valid_to date,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint reporting_lines_not_self check (person_id <> manager_id),
      constraint reporting_lines_valid_range check (valid_to is null or valid_to >= valid_from),
      -- at most one solid line per person at any point in time (so also at most one current one)
      constraint reporting_lines_one_solid exclude using gist (
        person_id with =, daterange(valid_from, valid_to, '[]') with &&
      ) where (line_type = 'solid')
    );
    create unique index reporting_lines_one_open_per_pair on kollege.reporting_lines (person_id, manager_id, line_type) where valid_to is null;
    create index reporting_lines_person on kollege.reporting_lines (person_id);
    create index reporting_lines_manager on kollege.reporting_lines (manager_id);

    -- Solid lines form a forest: following solid lines (overlapping in time with the new one) upwards
    -- from the new manager must never reach the person.
    create function kollege.prevent_reporting_cycle() returns trigger
      language plpgsql security definer set search_path = pg_catalog
      as $$
      begin
        if new.line_type <> 'solid' then
          return new;
        end if;
        perform pg_advisory_xact_lock(hashtext('kollege.reporting_lines'));
        if exists (
          with recursive chain (id) as (
            select new.manager_id
            union
            select r.manager_id
            from kollege.reporting_lines r
            join chain c on r.person_id = c.id
            where r.line_type = 'solid'
              and r.id <> new.id
              and daterange(r.valid_from, r.valid_to, '[]') && daterange(new.valid_from, new.valid_to, '[]')
          )
          select 1 from chain where id = new.person_id
        ) then
          raise exception 'solid reporting line % -> % would create a cycle', new.person_id, new.manager_id
            using errcode = '23514', hint = 'A person cannot (indirectly) manage their own manager.';
        end if;
        return new;
      end $$;
    create trigger reporting_lines_prevent_cycle
      before insert or update of person_id, manager_id, line_type, valid_from, valid_to on kollege.reporting_lines
      for each row execute function kollege.prevent_reporting_cycle();

    create table kollege.attribute_definitions (
      id uuid primary key default gen_random_uuid(),
      key text not null unique check (key ~ '^[a-z][a-z0-9_]*$'),
      label text not null,
      value_type kollege.attribute_value_type not null,
      enum_values text[],
      description text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint attribute_definitions_enum_values check (value_type <> 'enum' or cardinality(enum_values) > 0)
    );

    create table kollege.person_attributes (
      id uuid primary key default gen_random_uuid(),
      person_id uuid not null references kollege.people (id) on delete cascade,
      attribute_key text not null references kollege.attribute_definitions (key) on update cascade on delete cascade,
      value jsonb not null,
      valid_from date not null default current_date,
      valid_to date,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint person_attributes_valid_range check (valid_to is null or valid_to >= valid_from),
      constraint person_attributes_no_overlap exclude using gist (
        person_id with =, attribute_key with =, daterange(valid_from, valid_to, '[]') with &&
      )
    );
    create index person_attributes_person on kollege.person_attributes (person_id);

    -- value must match the definition's value_type
    create function kollege.check_person_attribute_value() returns trigger
      language plpgsql security definer set search_path = pg_catalog
      as $$
      declare
        def kollege.attribute_definitions;
        ok boolean;
      begin
        select * into def from kollege.attribute_definitions where key = new.attribute_key;
        ok := case def.value_type
          when 'text' then jsonb_typeof(new.value) = 'string'
          when 'number' then jsonb_typeof(new.value) = 'number'
          when 'boolean' then jsonb_typeof(new.value) = 'boolean'
          when 'date' then jsonb_typeof(new.value) = 'string' and (new.value #>> '{}') ~ '^\d{4}-\d{2}-\d{2}$'
          when 'enum' then jsonb_typeof(new.value) = 'string' and (new.value #>> '{}') = any (def.enum_values)
          else true
        end;
        if not ok then
          raise exception 'value % does not match attribute % (%)', new.value, new.attribute_key, def.value_type
            using errcode = '23514';
        end if;
        return new;
      end $$;
    create trigger person_attributes_check_value
      before insert or update of attribute_key, value on kollege.person_attributes
      for each row execute function kollege.check_person_attribute_value();
  `);

  for (const table of KOLLEGE_TABLES) {
    await knex.raw(String.raw`
      create trigger ${table}_set_updated_at before update on kollege.${table}
        for each row execute function kollege.set_updated_at();

      alter table kollege.${table} enable row level security;
      create policy ${table}_read on kollege.${table} for select
        to kollege_employee, kollege_hr, kollege_service using (true);
      create policy ${table}_hr_insert on kollege.${table} for insert to kollege_hr with check (true);
      create policy ${table}_hr_update on kollege.${table} for update to kollege_hr using (true) with check (true);
      create policy ${table}_hr_delete on kollege.${table} for delete to kollege_hr using (true);
    `);
  }

  await knex.raw(String.raw`
    grant usage on schema kollege to kollege_employee, kollege_hr, kollege_service;
    grant select on all tables in schema kollege to kollege_employee, kollege_hr, kollege_service;
    grant insert, update, delete on all tables in schema kollege to kollege_hr;
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    drop table if exists kollege.person_attributes, kollege.attribute_definitions, kollege.reporting_lines,
      kollege.memberships, kollege.org_unit_edges, kollege.org_units, kollege.people cascade;
    drop function if exists kollege.prevent_org_unit_cycle(), kollege.prevent_reporting_cycle(),
      kollege.check_person_attribute_value();
  `);
}
