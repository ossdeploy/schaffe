import type { Knex } from 'knex';

/** Views that kollege_hr may write to (auto-updatable, security_invoker → RLS of the base table applies). */
export const WRITABLE_VIEWS = [
  'people',
  'org_units',
  'org_unit_edges',
  'memberships',
  'reporting_lines',
  'attribute_definitions',
  'person_attributes',
] as const;

/** PostgREST surface (schema api): security_invoker views over kollege + RPC functions. */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    -- ── helpers (kollege schema, not exposed) ─────────────────────────────

    -- the unit itself and all descendants
    create function kollege.org_unit_subtree_ids(unit_id uuid) returns setof uuid
      language sql stable
      as $$
        with recursive tree (id) as (
          select $1
          union
          select e.child_id from kollege.org_unit_edges e join tree t on e.parent_id = t.id
        )
        select id from tree
      $$;

    create function kollege.org_unit_total_headcount(unit_id uuid) returns int
      language sql stable
      as $$
        select count(distinct m.person_id)::int
        from kollege.memberships m
        where m.org_unit_id in (select kollege.org_unit_subtree_ids($1))
          and kollege.is_current(m.valid_from, m.valid_to)
      $$;

    -- ── views ─────────────────────────────────────────────────────────────

    create view api.people with (security_invoker = true) as
    select
      p.id, p.employee_number, p.given_name, p.family_name, p.display_name, p.email, p.phone, p.job_title,
      p.worker_type, p.contractor_company, p.location, p.country_code, p.timezone, p.start_date, p.end_date,
      p.end_reason, p.avatar_url, p.created_at, p.updated_at,
      kollege.person_status(p.start_date, p.end_date) as status,
      (select m.org_unit_id from kollege.memberships m
        where m.person_id = p.id and m.is_primary
        order by kollege.validity_rank(m.valid_from, m.valid_to), m.valid_from desc limit 1) as primary_org_unit_id,
      (select u.name from kollege.memberships m join kollege.org_units u on u.id = m.org_unit_id
        where m.person_id = p.id and m.is_primary
        order by kollege.validity_rank(m.valid_from, m.valid_to), m.valid_from desc limit 1) as primary_org_unit_name,
      (select u.code from kollege.memberships m join kollege.org_units u on u.id = m.org_unit_id
        where m.person_id = p.id and m.is_primary
        order by kollege.validity_rank(m.valid_from, m.valid_to), m.valid_from desc limit 1) as primary_org_unit_code,
      (select r.manager_id from kollege.reporting_lines r
        where r.person_id = p.id and r.line_type = 'solid'
        order by kollege.validity_rank(r.valid_from, r.valid_to), r.valid_from desc limit 1) as manager_id,
      (select mp.display_name from kollege.reporting_lines r join kollege.people mp on mp.id = r.manager_id
        where r.person_id = p.id and r.line_type = 'solid'
        order by kollege.validity_rank(r.valid_from, r.valid_to), r.valid_from desc limit 1) as manager_name,
      (select count(*)::int from kollege.reporting_lines r
        where r.manager_id = p.id and r.line_type = 'solid' and kollege.is_current(r.valid_from, r.valid_to)) as direct_report_count,
      greatest(0, least(coalesce(p.end_date, current_date), current_date) - p.start_date)::int as tenure_days
    from kollege.people p;

    create view api.org_units with (security_invoker = true) as
    select
      u.id, u.code, u.name, u.kind, u.description, u.cost_center, u.valid_from, u.valid_to, u.created_at, u.updated_at,
      (select e.parent_id from kollege.org_unit_edges e
        where e.child_id = u.id and e.edge_type = 'primary') as primary_parent_id,
      coalesce((select array_agg(e.parent_id order by e.edge_type, e.created_at, e.parent_id)
        from kollege.org_unit_edges e where e.child_id = u.id), '{}'::uuid[]) as parent_ids,
      (select count(*)::int from kollege.org_unit_edges e where e.parent_id = u.id) as child_count,
      (select count(distinct m.person_id)::int from kollege.memberships m
        where m.org_unit_id = u.id and kollege.is_current(m.valid_from, m.valid_to)) as member_count,
      kollege.org_unit_total_headcount(u.id) as total_headcount,
      (select m.person_id from kollege.memberships m
        where m.org_unit_id = u.id and m.role = 'lead' and kollege.is_current(m.valid_from, m.valid_to)
        order by m.valid_from limit 1) as lead_person_id,
      (select lp.display_name from kollege.memberships m join kollege.people lp on lp.id = m.person_id
        where m.org_unit_id = u.id and m.role = 'lead' and kollege.is_current(m.valid_from, m.valid_to)
        order by m.valid_from limit 1) as lead_name
    from kollege.org_units u;

    create view api.org_unit_edges with (security_invoker = true) as
    select e.parent_id, e.child_id, e.edge_type, e.created_at, e.updated_at
    from kollege.org_unit_edges e;

    create view api.memberships with (security_invoker = true) as
    select
      m.id, m.person_id, m.org_unit_id, m.role, m.is_primary, m.allocation_percent, m.valid_from, m.valid_to,
      m.created_at, m.updated_at,
      (select p.display_name from kollege.people p where p.id = m.person_id) as person_name,
      (select u.name from kollege.org_units u where u.id = m.org_unit_id) as org_unit_name,
      (select u.code from kollege.org_units u where u.id = m.org_unit_id) as org_unit_code,
      (select u.kind from kollege.org_units u where u.id = m.org_unit_id) as org_unit_kind,
      kollege.is_current(m.valid_from, m.valid_to) as is_current
    from kollege.memberships m;

    create view api.reporting_lines with (security_invoker = true) as
    select
      r.id, r.person_id, r.manager_id, r.line_type, r.valid_from, r.valid_to, r.created_at, r.updated_at,
      (select p.display_name from kollege.people p where p.id = r.person_id) as person_name,
      (select p.job_title from kollege.people p where p.id = r.person_id) as person_job_title,
      (select p.display_name from kollege.people p where p.id = r.manager_id) as manager_name,
      (select p.job_title from kollege.people p where p.id = r.manager_id) as manager_job_title,
      kollege.is_current(r.valid_from, r.valid_to) as is_current
    from kollege.reporting_lines r;

    create view api.attribute_definitions with (security_invoker = true) as
    select d.id, d.key, d.label, d.value_type, d.enum_values, d.description, d.created_at, d.updated_at
    from kollege.attribute_definitions d;

    create view api.person_attributes with (security_invoker = true) as
    select
      a.id, a.person_id, a.attribute_key, a.value, a.valid_from, a.valid_to, a.created_at, a.updated_at,
      (select d.label from kollege.attribute_definitions d where d.key = a.attribute_key) as label,
      (select d.value_type from kollege.attribute_definitions d where d.key = a.attribute_key) as value_type,
      kollege.is_current(a.valid_from, a.valid_to) as is_current
    from kollege.person_attributes a;

    create view api.change_log with (security_invoker = true) as
    select
      c.id, c.occurred_at, c.txid, c.actor_sub, c.actor_email, c.table_name, c.row_id, c.operation,
      c.old_data, c.new_data, c.changed_fields, c.subject_person_id, c.subject_org_unit_id
    from audit.change_log c;

    comment on view api.people is 'People (employees + contractors) with computed status, primary org unit, solid-line manager.';
    comment on view api.org_units is 'Org units (DAG) with parents, counts, headcount and lead.';
    comment on view api.org_unit_edges is 'Parent → child edges of the org unit DAG (one primary parent per child).';
    comment on view api.memberships is 'Person ↔ org unit memberships (role, allocation, validity).';
    comment on view api.reporting_lines is 'Solid and dotted reporting lines.';
    comment on view api.attribute_definitions is 'Definitions of generic person attributes.';
    comment on view api.person_attributes is 'Generic person attribute values (jsonb) with validity.';
    comment on view api.change_log is 'Read-only transaction log of every change to the kollege tables.';

    -- ── functions (RPC) ───────────────────────────────────────────────────

    create function api.search(q text, max_results int default 20)
      returns table (kind text, id uuid, title text, subtitle text, rank real)
      language sql stable
      set search_path = pg_catalog, public
      as $$
        with t as (
          select lower(btrim(coalesce(search.q, ''))) as term,
                 replace(replace(replace(lower(btrim(coalesce(search.q, ''))), '\', '\\'), '%', '\%'), '_', '\_') as esc
        ),
        hits as (
          select 'person'::text as kind, p.id, p.display_name as title,
            concat_ws(' · ', p.job_title,
              (select u.name from kollege.memberships m join kollege.org_units u on u.id = m.org_unit_id
                where m.person_id = p.id and m.is_primary
                order by kollege.validity_rank(m.valid_from, m.valid_to), m.valid_from desc limit 1),
              case kollege.person_status(p.start_date, p.end_date)
                when 'left' then 'left' when 'preboarding' then 'preboarding' end) as subtitle,
            (greatest(
                word_similarity(t.term, lower(p.display_name)),
                similarity(t.term, lower(p.email::text)) * 0.8,
                word_similarity(t.term, lower(coalesce(p.job_title, ''))) * 0.5,
                case when lower(p.employee_number) = t.term then 1 else 0 end)
              + case when lower(p.given_name) like t.esc || '%' or lower(p.family_name) like t.esc || '%'
                       or lower(p.display_name) like t.esc || '%' or lower(p.email::text) like t.esc || '%'
                       or lower(p.employee_number) like t.esc || '%' then 0.5 else 0 end
              - case when kollege.person_status(p.start_date, p.end_date) = 'left' then 0.2 else 0 end
            )::real as rank
          from kollege.people p, t
          where t.term <> '' and (
            t.term <% lower(p.display_name)
            or lower(p.display_name) like '%' || t.esc || '%'
            or lower(p.email::text) like t.esc || '%'
            or lower(p.employee_number) like t.esc || '%'
            or lower(coalesce(p.job_title, '')) like '%' || t.esc || '%'
          )
          union all
          select 'org_unit'::text, u.id, u.name,
            concat_ws(' · ', u.code, initcap(u.kind::text)),
            (greatest(
                word_similarity(t.term, lower(u.name)),
                case when lower(u.code) = t.term then 1 else 0 end)
              + case when lower(u.code) like t.esc || '%' or lower(u.name) like t.esc || '%' then 0.5 else 0 end
              + 0.05
            )::real
          from kollege.org_units u, t
          where t.term <> '' and (
            t.term <% lower(u.name)
            or lower(u.name) like '%' || t.esc || '%'
            or lower(u.code) like t.esc || '%'
          )
        )
        select h.kind, h.id, h.title, nullif(h.subtitle, ''), h.rank
        from hits h
        order by h.rank desc, h.title
        limit greatest(1, least(coalesce(search.max_results, 20), 100))
      $$;
    comment on function api.search(text, int) is 'Trigram + prefix search over people (name, email, employee number, job title) and org units (code, name).';

    create function api.org_unit_descendants(unit_id uuid)
      returns table (id uuid, name text, code text, kind kollege.org_unit_kind, depth int)
      language sql stable
      as $$
        with recursive tree (id, depth) as (
          select org_unit_descendants.unit_id, 0
          union all
          select e.child_id, t.depth + 1
          from kollege.org_unit_edges e join tree t on e.parent_id = t.id
          where t.depth < 64
        )
        select u.id, u.name, u.code, u.kind, min(t.depth)::int as depth
        from tree t join kollege.org_units u on u.id = t.id
        group by u.id, u.name, u.code, u.kind
        order by min(t.depth), u.name
      $$;
    comment on function api.org_unit_descendants(uuid) is 'The unit (depth 0) and all descendants via primary and secondary edges (minimal depth).';

    create function api.org_unit_ancestors(unit_id uuid)
      returns table (id uuid, name text, code text, kind kollege.org_unit_kind, depth int)
      language sql stable
      as $$
        with recursive tree (id, depth) as (
          select org_unit_ancestors.unit_id, 0
          union all
          select e.parent_id, t.depth + 1
          from kollege.org_unit_edges e join tree t on e.child_id = t.id
          where t.depth < 64
        )
        select u.id, u.name, u.code, u.kind, min(t.depth)::int as depth
        from tree t join kollege.org_units u on u.id = t.id
        group by u.id, u.name, u.code, u.kind
        order by min(t.depth), u.name
      $$;
    comment on function api.org_unit_ancestors(uuid) is 'The unit (depth 0) and all ancestors via primary and secondary edges (minimal depth).';

    create function api.management_chain(person_id uuid)
      returns table (id uuid, display_name text, job_title text, depth int)
      language sql stable
      as $$
        with recursive chain (id, depth, path) as (
          select management_chain.person_id, 0, array[management_chain.person_id]
          union all
          select r.manager_id, c.depth + 1, c.path || r.manager_id
          from chain c
          cross join lateral (
            select rl.manager_id from kollege.reporting_lines rl
            where rl.person_id = c.id and rl.line_type = 'solid'
            order by kollege.validity_rank(rl.valid_from, rl.valid_to), rl.valid_from desc
            limit 1
          ) r
          where not r.manager_id = any (c.path) and c.depth < 64
        )
        select p.id, p.display_name, p.job_title, c.depth
        from chain c join kollege.people p on p.id = c.id
        order by c.depth
      $$;
    comment on function api.management_chain(uuid) is 'The person (depth 0), their solid-line manager (1), and so on up to the top.';

    create function api.headcount_timeline(months int default 24, org_unit_id uuid default null)
      returns table (month date, headcount int, joiners int, leavers int, employees int, contractors int)
      language sql stable
      as $$
        with points as (
          select m::date as month_start,
                 (m + interval '1 month - 1 day')::date as month_end,
                 least((m + interval '1 month - 1 day')::date, current_date) as as_of
          from generate_series(
            date_trunc('month', current_date) - make_interval(months => greatest(1, least(coalesce(headcount_timeline.months, 24), 240)) - 1),
            date_trunc('month', current_date),
            interval '1 month'
          ) m
        ),
        units as (
          select kollege.org_unit_subtree_ids(headcount_timeline.org_unit_id) as id
          where headcount_timeline.org_unit_id is not null
        ),
        scope as (
          select p.id, p.start_date, p.end_date, p.worker_type
          from kollege.people p
          where headcount_timeline.org_unit_id is null
             or exists (select 1 from kollege.memberships m where m.person_id = p.id and m.org_unit_id in (select id from units))
        ),
        facts as (
          select pt.month_start, s.worker_type,
            (s.start_date <= pt.as_of and (s.end_date is null or s.end_date >= pt.as_of)
              and (headcount_timeline.org_unit_id is null or exists (
                select 1 from kollege.memberships m
                where m.person_id = s.id and m.org_unit_id in (select id from units)
                  and m.valid_from <= pt.as_of and (m.valid_to is null or m.valid_to >= pt.as_of)))) as active,
            s.start_date between pt.month_start and pt.as_of as joined,
            s.end_date between pt.month_start and pt.as_of as left_
          from points pt left join scope s on true
        )
        select f.month_start,
          (count(*) filter (where f.active))::int,
          (count(*) filter (where f.joined))::int,
          (count(*) filter (where f.left_))::int,
          (count(*) filter (where f.active and f.worker_type <> 'contractor'))::int,
          (count(*) filter (where f.active and f.worker_type = 'contractor'))::int
        from facts f
        group by f.month_start
        order by f.month_start
      $$;
    comment on function api.headcount_timeline(int, uuid) is 'Monthly headcount (end of month, today for the current month), joiners, leavers; optionally for an org unit subtree.';

    -- ── grants ────────────────────────────────────────────────────────────
    grant usage on schema api to kollege_employee, kollege_hr, kollege_service;
    grant select on all tables in schema api to kollege_employee, kollege_hr, kollege_service;
    revoke execute on all functions in schema api from public;
    grant execute on all functions in schema api to kollege_employee, kollege_hr, kollege_service;
  `);
  await knex.raw(`grant insert, update, delete on ${WRITABLE_VIEWS.map((v) => `api.${v}`).join(', ')} to kollege_hr`);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    drop function if exists api.search(text, int), api.org_unit_descendants(uuid), api.org_unit_ancestors(uuid),
      api.management_chain(uuid), api.headcount_timeline(int, uuid);
    drop view if exists api.change_log, api.person_attributes, api.attribute_definitions, api.reporting_lines,
      api.memberships, api.org_unit_edges, api.org_units, api.people;
    drop function if exists kollege.org_unit_total_headcount(uuid), kollege.org_unit_subtree_ids(uuid);
  `);
}
