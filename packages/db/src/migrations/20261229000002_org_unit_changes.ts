import type { Knex } from 'knex';

/**
 * Org units get a purpose. HR adds and removes them, also ahead of time, and looks at the structure on a past day.
 * valid_from / valid_to are the first / last day. Like planned changes of people (20261002000001), planned units and the
 * planned end of a unit are visible to HR only. A plain DELETE would cascade to past memberships, OKRs, positions and trainings.
 */
const viewSql = (validTo: string, more = '') => `
    create or replace view api.org_units with (security_invoker = true) as
    select
      u.id, u.code, u.name, u.kind, u.description, u.cost_center, u.valid_from, ${validTo} as valid_to, u.created_at, u.updated_at,
      (select e.parent_id from schaffe.org_unit_edges e
        where e.child_id = u.id and e.edge_type = 'primary') as primary_parent_id,
      coalesce((select array_agg(e.parent_id order by e.edge_type, e.created_at, e.parent_id)
        from schaffe.org_unit_edges e where e.child_id = u.id), '{}'::uuid[]) as parent_ids,
      (select count(*)::int from schaffe.org_unit_edges e where e.parent_id = u.id) as child_count,
      (select count(distinct m.person_id)::int from schaffe.memberships m
        where m.org_unit_id = u.id and schaffe.is_current(m.valid_from, m.valid_to)) as member_count,
      schaffe.org_unit_total_headcount(u.id) as total_headcount,
      (select m.person_id from schaffe.memberships m
        where m.org_unit_id = u.id and m.role = 'lead' and schaffe.is_current(m.valid_from, m.valid_to)
        order by m.valid_from limit 1) as lead_person_id,
      (select lp.display_name from schaffe.memberships m join schaffe.people lp on lp.id = m.person_id
        where m.org_unit_id = u.id and m.role = 'lead' and schaffe.is_current(m.valid_from, m.valid_to)
        order by m.valid_from limit 1) as lead_name${more}
    from schaffe.org_units u;`;

export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    alter table schaffe.org_units add column purpose text;
    comment on column schaffe.org_units.purpose is 'Why the unit exists and what it is responsible for.';

    -- ── planned units: HR only ────────────────────────────────────────────
    ${viewSql('case when u.valid_to < current_date or (select schaffe.is_hr()) then u.valid_to end', ', u.purpose')}
    create trigger org_units_write instead of insert or update on api.org_units for each row execute function schaffe.write_through_view();

    create function schaffe.is_planned_unit(unit_id uuid) returns boolean
      language sql stable security definer
      set search_path = pg_catalog
      as $$ select exists (select 1 from schaffe.org_units u where u.id = $1 and u.valid_from > current_date) $$;

    -- whoever may see a planned membership may see its unit
    create policy org_units_planned on schaffe.org_units as restrictive for select to schaffe_employee, schaffe_service
      using (valid_from <= current_date or id in (select m.org_unit_id from schaffe.memberships m));
    create policy org_unit_edges_planned on schaffe.org_unit_edges as restrictive for select to schaffe_employee, schaffe_service
      using (not schaffe.is_planned_unit(child_id));
    create policy change_log_planned_units on audit.change_log as restrictive for select to schaffe_employee, schaffe_service
      using (case table_name
        when 'org_units' then not schaffe.tells_private(old_data) and not schaffe.tells_private(new_data)
        when 'org_unit_edges' then not schaffe.is_planned_unit((coalesce(new_data, old_data) ->> 'child_id')::uuid)
        else true end);

    -- ── add and remove ────────────────────────────────────────────────────
    create function api.add_org_unit(code text, name text, kind text, parent_id uuid default null, valid_from date default current_date,
        description text default null, cost_center text default null, purpose text default null)
      returns uuid
      language plpgsql
      set search_path = pg_catalog
      as $$
      declare v_id uuid;
      begin
        if exists (select 1 from schaffe.org_units p where p.id = $4 and (p.valid_from > $5 or p.valid_to < $5)) then
          raise exception 'The parent unit does not exist on %', $5 using errcode = '22023';
        end if;
        insert into schaffe.org_units (code, name, kind, valid_from, description, cost_center, purpose)
          values ($1, btrim($2), $3::schaffe.org_unit_kind, $5, nullif(btrim($6), ''), nullif(btrim($7), ''), nullif(btrim($8), '')) returning id into v_id;
        if $4 is not null then
          insert into schaffe.org_unit_edges (parent_id, child_id) values ($4, v_id);
        end if;
        return v_id;
      end $$;
    comment on function api.add_org_unit(text, text, text, uuid, date, text, text, text) is
      'Creates an org unit below its primary parent, from a day on that may be in the future, and returns its id. HR only.';

    -- security definer: must also see what is hidden from HR, or a deletion would take it along
    create function api.remove_org_unit(unit_id uuid, effective_on date default current_date) returns date
      language plpgsql security definer
      set search_path = pg_catalog
      as $$
      declare
        v_from date;
        v_last date;
      begin
        if $2 is null or $2 < current_date then
          raise exception 'A unit can be removed from today on, not earlier' using errcode = '22023';
        end if;
        select u.valid_from into v_from from schaffe.org_units u where u.id = $1 for update; -- blocks new references meanwhile
        if not found then
          raise exception 'This org unit does not exist any more' using errcode = '22023';
        end if;
        v_last := greatest(v_from, $2 - 1);
        if exists (select 1 from schaffe.org_unit_edges e join schaffe.org_units c on c.id = e.child_id
            where e.parent_id = $1 and (c.valid_to is null or c.valid_to > v_last)) then
          raise exception 'This unit still has sub-units after %. Move or remove them first.', v_last using errcode = '22023';
        end if;
        if exists (select 1 from schaffe.memberships m join schaffe.people p on p.id = m.person_id
            where m.org_unit_id = $1 and (m.valid_to is null or m.valid_to > v_last) and (p.end_date is null or p.end_date > v_last)) then
          raise exception 'This unit still has members after %. Move them first.', v_last using errcode = '22023';
        end if;
        if exists (select 1 from schaffe.positions p where p.org_unit_id = $1 and p.status not in ('filled', 'cancelled')) then
          raise exception 'This unit still has positions to fill. Move or cancel them first.' using errcode = '22023';
        end if;

        if $2 > current_date
          or exists (select 1 from schaffe.org_unit_edges e where e.parent_id = $1)
          or exists (select 1 from schaffe.memberships m where m.org_unit_id = $1)
          or exists (select 1 from schaffe.positions p where p.org_unit_id = $1)
          or exists (select 1 from schaffe.okrs o where o.owner_org_unit_id = $1)
          or exists (select 1 from schaffe.training_assignments t where t.org_unit_id = $1) then
          update schaffe.org_units u set valid_to = v_last where u.id = $1;
          return v_last;
        end if;
        delete from schaffe.org_units u where u.id = $1;
        return null;
      end $$;
    comment on function api.remove_org_unit(uuid, date) is
      'Ends an org unit so that it is gone on effective_on, and returns its last day; null if it was deleted because nothing ever referred to it. '
      'Refused while it has sub-units, members or positions to fill. HR only.';

    -- ── the structure on a past day ──────────────────────────────────────────
    create function api.org_units_as_of(on_date date)
      returns table (id uuid, code text, name text, kind text, description text, cost_center text, valid_from date, valid_to date,
        created_at timestamptz, updated_at timestamptz, primary_parent_id uuid, parent_ids uuid[], child_count int, member_count int,
        total_headcount int, lead_person_id uuid, lead_name text, purpose text)
      language plpgsql stable security definer
      set search_path = pg_catalog
      as $$
      #variable_conflict use_column
      begin
        if $1 is null or $1 > current_date then
          raise exception 'on_date must not be in the future' using errcode = '22023';
        end if;
        return query
        with recursive
        units as materialized (
          select (r ->> 'id')::uuid as id, r from schaffe.rows_as_of('org_units', ($1 + 1)::timestamptz - interval '1 microsecond') r
          where (r ->> 'valid_from')::date <= $1 and coalesce((r ->> 'valid_to')::date, $1) >= $1
        ),
        -- as in api.directory_as_of: edges have no id, the last event per key wins
        edges as materialized (
          select k.parent_id, k.child_id, k.edge_type, k.created_at from (
            select distinct on (e.child_id, e.parent_id) e.*
            from audit.change_log c
            cross join lateral (
              select (x.data ->> 'child_id')::uuid as child_id, (x.data ->> 'parent_id')::uuid as parent_id, x.data ->> 'edge_type' as edge_type,
                x.data ->> 'created_at' as created_at, x.alive
              from (values (c.old_data, false), (c.new_data, true)) x (data, alive) where x.data is not null
            ) e
            where c.table_name = 'org_unit_edges' and c.occurred_at < ($1 + 1)::timestamptz
            order by e.child_id, e.parent_id, c.occurred_at desc, c.id desc, e.alive desc
          ) k
          where k.alive and k.parent_id in (select u.id from units u) and k.child_id in (select u.id from units u)
        ),
        below (unit_id, id) as (
          select u.id, u.id from units u
          union
          select b.unit_id, e.child_id from below b join edges e on e.parent_id = b.id
        ),
        members as materialized (
          select (r ->> 'org_unit_id')::uuid as unit_id, (r ->> 'person_id')::uuid as person_id, r ->> 'role' as role, r ->> 'valid_from' as valid_from
          from schaffe.rows_as_of('memberships', ($1 + 1)::timestamptz - interval '1 microsecond') r
          where (r ->> 'valid_from')::date <= $1 and coalesce((r ->> 'valid_to')::date, $1) >= $1
        ),
        leads as (
          select distinct on (m.unit_id) m.unit_id, m.person_id from members m where m.role = 'lead' order by m.unit_id, m.valid_from
        ),
        people as materialized (
          select (r ->> 'id')::uuid as id, r ->> 'display_name' as name
          from schaffe.rows_as_of('people', ($1 + 1)::timestamptz - interval '1 microsecond') r
        ),
        heads as (
          select b.unit_id, count(distinct m.person_id)::int as total, (count(distinct m.person_id) filter (where b.id = b.unit_id))::int as direct
          from below b join members m on m.unit_id = b.id group by b.unit_id
        )
        select u.id, u.r ->> 'code', u.r ->> 'name', u.r ->> 'kind', u.r ->> 'description', u.r ->> 'cost_center',
          (u.r ->> 'valid_from')::date, (u.r ->> 'valid_to')::date, (u.r ->> 'created_at')::timestamptz, (u.r ->> 'updated_at')::timestamptz,
          (select e.parent_id from edges e where e.child_id = u.id and e.edge_type = 'primary'),
          coalesce((select array_agg(e.parent_id order by e.edge_type = 'primary' desc, e.created_at, e.parent_id) from edges e where e.child_id = u.id), '{}'),
          (select count(*)::int from edges e where e.parent_id = u.id),
          coalesce(h.direct, 0), coalesce(h.total, 0), l.person_id, p.name, u.r ->> 'purpose'
        from units u
        left join heads h on h.unit_id = u.id
        left join leads l on l.unit_id = u.id
        left join people p on p.id = l.person_id
        order by 3;
      end $$;
    comment on function api.org_units_as_of(date) is
      'The org units at the end of a day, as recorded then, like api.org_units without planned units. HR only.';

    revoke execute on function api.add_org_unit(text, text, text, uuid, date, text, text, text), api.remove_org_unit(uuid, date), api.org_units_as_of(date) from public;
    grant execute on function api.add_org_unit(text, text, text, uuid, date, text, text, text), api.remove_org_unit(uuid, date), api.org_units_as_of(date) to schaffe_hr;
  `.replaceAll('?', String.raw`\?`));
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    drop function api.org_units_as_of(date), api.remove_org_unit(uuid, date), api.add_org_unit(text, text, text, uuid, date, text, text, text);
    drop policy change_log_planned_units on audit.change_log;
    drop policy org_unit_edges_planned on schaffe.org_unit_edges;
    drop policy org_units_planned on schaffe.org_units;
    drop function schaffe.is_planned_unit(uuid);
    drop view api.org_units; -- a replaced view cannot lose a column
    alter table schaffe.org_units drop column purpose;
    ${viewSql('u.valid_to')}
    grant select on api.org_units to schaffe_employee, schaffe_hr, schaffe_service;
    grant insert, update, delete on api.org_units to schaffe_hr;
    comment on view api.org_units is 'Org units (DAG) with parents, counts, headcount and lead.';
  `);
}
