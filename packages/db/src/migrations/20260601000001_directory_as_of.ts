import type { Knex } from 'knex';

/**
 * Point-in-time directory (specs/03-point-in-time.md): who worked in which unit and department, for whom, at an
 * instant — rebuilt from the change log, so it shows what was recorded at that moment, not later corrections.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    -- the rows of a table (with an id column) as they were at an instant
    create function schaffe.rows_as_of(table_name text, as_of timestamptz) returns setof jsonb
      language sql stable
      set search_path = pg_catalog
      as $$
        select l.new_data from (
          select distinct on (c.row_id) c.new_data
          from audit.change_log c
          where c.table_name = $1 and c.occurred_at <= $2
          order by c.row_id, c.occurred_at desc, c.id desc
        ) l where l.new_data is not null -- null = deleted
      $$;

    create function api.directory_as_of(as_of timestamptz)
      returns table (
        person_id uuid, employee_number text, display_name text, job_title text, worker_type text,
        membership_role text, is_primary boolean, allocation_percent int,
        org_unit_id uuid, org_unit_code text, org_unit_name text,
        department_id uuid, department_code text, department_name text,
        division_id uuid, division_code text, division_name text,
        manager_id uuid, manager_name text)
      language plpgsql stable
      set search_path = pg_catalog
      as $$
      #variable_conflict use_column
      declare
        t timestamptz := directory_as_of.as_of;
        d date := t::date;
      begin
        if t is null or t > now() then
          raise exception 'as_of must be a point in time in the past' using errcode = '22023';
        end if;
        return query
        with recursive
        people as materialized (
          select (r ->> 'id')::uuid as id, r from schaffe.rows_as_of('people', t) r
        ),
        units as materialized (
          select (r ->> 'id')::uuid as id, r ->> 'code' as code, r ->> 'name' as name, r ->> 'kind' as kind from schaffe.rows_as_of('org_units', t) r
        ),
        -- edges have no id: every change ends the old key and starts the new one, the last event per key wins
        edges as materialized (
          select k.child_id, k.parent_id from (
            select distinct on (e.child_id, e.parent_id) e.*
            from audit.change_log c
            cross join lateral (
              select (x.data ->> 'child_id')::uuid as child_id, (x.data ->> 'parent_id')::uuid as parent_id, x.data ->> 'edge_type' as edge_type, x.alive
              from (values (c.old_data, false), (c.new_data, true)) x (data, alive) where x.data is not null
            ) e
            where c.table_name = 'org_unit_edges' and c.occurred_at <= t
            order by e.child_id, e.parent_id, c.occurred_at desc, c.id desc, e.alive desc
          ) k where k.alive and k.edge_type = 'primary'
        ),
        up (unit_id, ancestor_id, depth) as (
          select u.id, u.id, 0 from units u
          union all
          select up.unit_id, e.parent_id, up.depth + 1 from up join edges e on e.child_id = up.ancestor_id where up.depth < 64
        ),
        -- nearest department / division at or above each unit
        above as materialized (
          select distinct on (up.unit_id, a.kind) up.unit_id, a.kind, a.id, a.code, a.name
          from up join units a on a.id = up.ancestor_id
          where a.kind in ('department', 'division')
          order by up.unit_id, a.kind, up.depth
        ),
        memberships as materialized (
          select r from schaffe.rows_as_of('memberships', t) r
          where (r ->> 'valid_from')::date <= d and coalesce((r ->> 'valid_to')::date, d) >= d
        ),
        lines as materialized (
          select (r ->> 'person_id')::uuid as person_id, (r ->> 'manager_id')::uuid as manager_id from schaffe.rows_as_of('reporting_lines', t) r
          where r ->> 'line_type' = 'solid' and (r ->> 'valid_from')::date <= d and coalesce((r ->> 'valid_to')::date, d) >= d
        )
        select p.id, p.r ->> 'employee_number', p.r ->> 'display_name', p.r ->> 'job_title', p.r ->> 'worker_type',
          m.r ->> 'role', (m.r ->> 'is_primary')::boolean, (m.r ->> 'allocation_percent')::int,
          u.id, u.code, u.name, dep.id, dep.code, dep.name, div.id, div.code, div.name,
          l.manager_id, mp.r ->> 'display_name'
        from people p
        left join memberships m on (m.r ->> 'person_id')::uuid = p.id
        left join units u on u.id = (m.r ->> 'org_unit_id')::uuid
        left join above dep on dep.unit_id = u.id and dep.kind = 'department'
        left join above div on div.unit_id = u.id and div.kind = 'division'
        left join lines l on l.person_id = p.id
        left join people mp on mp.id = l.manager_id
        where (p.r ->> 'start_date')::date <= d and coalesce((p.r ->> 'end_date')::date, d) >= d
        order by 3, 1, 7 desc nulls last, 10;
      end $$;
    comment on function api.directory_as_of(timestamptz) is
      'Who worked where at an instant, as recorded then: one row per person and membership, with department, division and manager. HR only.';

    revoke execute on function api.directory_as_of(timestamptz) from public;
    grant execute on function api.directory_as_of(timestamptz) to schaffe_hr, schaffe_service;
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    drop function if exists api.directory_as_of(timestamptz);
    drop function if exists schaffe.rows_as_of(text, timestamptz);
  `);
}
