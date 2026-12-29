import type { Knex } from 'knex';

/**
 * What only the person, the line managers above them (direct and transitive) and HR see, not colleagues or the service role:
 * - planned changes: future records, the end of a running record, the last day. A record that starts with the employment
 *   is no change, so new colleagues keep their unit and manager.
 * - absences and their reason, retirement date, leaving reason.
 * Everybody else only gets people.out_of_office: absent today, without reason or dates. The attribute out_of_office is for
 * every absence that is no parental leave, so that the flag does not give the reason away.
 */
const VIEWS = ['people', 'memberships', 'reporting_lines', 'person_attributes'] as const;
const CONFIDENTIAL = `('parental_leave', 'out_of_office', 'retirement_date')`;

/** HR, the person, or a line manager above them; the subselects are evaluated once per query */
const seesAll = (person: string) =>
  `((select schaffe.is_hr()) or ${person} = (select schaffe.current_person_id()) or ${person} = any ((select schaffe.my_transitive_report_ids())::uuid[]))`;

/** The four views of 20260101000004_api.ts; `masked` hides planned last days from everybody else. */
function viewsSql(masked: boolean): string {
  const lastDay = (person: string, date: string) => (masked ? `case when ${date} < current_date or ${seesAll(person)} then ${date} end` : date);
  const endDate = lastDay('p.id', 'p.end_date');
  const primaryUnit = (column: string) => `(select ${column} from schaffe.memberships m join schaffe.org_units u on u.id = m.org_unit_id
        where m.person_id = p.id and m.is_primary
        order by schaffe.validity_rank(m.valid_from, m.valid_to), m.valid_from desc limit 1)`;
  const manager = (column: string) => `(select ${column} from schaffe.reporting_lines r join schaffe.people mp on mp.id = r.manager_id
        where r.person_id = p.id and r.line_type = 'solid'
        order by schaffe.validity_rank(r.valid_from, r.valid_to), r.valid_from desc limit 1)`;
  return `
    create or replace view api.people with (security_invoker = true) as
    select
      p.id, p.employee_number, p.given_name, p.family_name, p.display_name, p.email, p.phone, p.job_title,
      p.worker_type, p.contractor_company, p.location, p.country_code, p.timezone, p.start_date, ${endDate} as end_date,
      ${masked ? `case when ${seesAll('p.id')} then p.end_reason end` : 'p.end_reason'} as end_reason, p.avatar_url, p.created_at, p.updated_at,
      schaffe.person_status(p.start_date, ${endDate}) as status,
      ${primaryUnit('m.org_unit_id')} as primary_org_unit_id,
      ${primaryUnit('u.name')} as primary_org_unit_name,
      ${primaryUnit('u.code')} as primary_org_unit_code,
      ${manager('r.manager_id')} as manager_id,
      ${manager('mp.display_name')} as manager_name,
      (select count(*)::int from schaffe.reporting_lines r
        where r.manager_id = p.id and r.line_type = 'solid' and schaffe.is_current(r.valid_from, r.valid_to)) as direct_report_count,
      greatest(0, least(coalesce(p.end_date, current_date), current_date) - p.start_date)::int as tenure_days
      ${masked ? ', coalesce(p.end_date >= current_date, true) and schaffe.is_absent(p.id) as out_of_office' : ''}
    from schaffe.people p;

    create or replace view api.memberships with (security_invoker = true) as
    select
      m.id, m.person_id, m.org_unit_id, m.role, m.is_primary, m.allocation_percent, m.valid_from, ${lastDay('m.person_id', 'm.valid_to')} as valid_to,
      m.created_at, m.updated_at,
      (select p.display_name from schaffe.people p where p.id = m.person_id) as person_name,
      (select u.name from schaffe.org_units u where u.id = m.org_unit_id) as org_unit_name,
      (select u.code from schaffe.org_units u where u.id = m.org_unit_id) as org_unit_code,
      (select u.kind from schaffe.org_units u where u.id = m.org_unit_id) as org_unit_kind,
      schaffe.is_current(m.valid_from, m.valid_to) as is_current
    from schaffe.memberships m;

    create or replace view api.reporting_lines with (security_invoker = true) as
    select
      r.id, r.person_id, r.manager_id, r.line_type, r.valid_from, ${lastDay('r.person_id', 'r.valid_to')} as valid_to, r.created_at, r.updated_at,
      (select p.display_name from schaffe.people p where p.id = r.person_id) as person_name,
      (select p.job_title from schaffe.people p where p.id = r.person_id) as person_job_title,
      (select p.display_name from schaffe.people p where p.id = r.manager_id) as manager_name,
      (select p.job_title from schaffe.people p where p.id = r.manager_id) as manager_job_title,
      schaffe.is_current(r.valid_from, r.valid_to) as is_current
    from schaffe.reporting_lines r;

    create or replace view api.person_attributes with (security_invoker = true) as
    select
      a.id, a.person_id, a.attribute_key, a.value, a.valid_from, ${lastDay('a.person_id', 'a.valid_to')} as valid_to, a.created_at, a.updated_at,
      (select d.label from schaffe.attribute_definitions d where d.key = a.attribute_key) as label,
      (select d.value_type from schaffe.attribute_definitions d where d.key = a.attribute_key) as value_type,
      schaffe.is_current(a.valid_from, a.valid_to) as is_current
    from schaffe.person_attributes a;
  `;
}

export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    -- everyone below the caller in the current solid lines
    create function schaffe.my_transitive_report_ids() returns uuid[]
      language sql stable security definer
      set search_path = pg_catalog
      as $$
        with recursive below (id) as (
          select schaffe.my_report_ids()
          union
          select r.person_id from below b join schaffe.reporting_lines r on r.manager_id = b.id
          where r.line_type = 'solid' and schaffe.is_current(r.valid_from, r.valid_to)
        )
        select coalesce(array_agg(id), '{}') from below
      $$;

    -- the only thing colleagues learn about an absence
    create function schaffe.is_absent(person_id uuid) returns boolean
      language sql stable security definer
      set search_path = pg_catalog
      as $$
        select exists (
          select 1 from schaffe.person_attributes a
          where a.person_id = $1 and a.attribute_key in ('parental_leave', 'out_of_office') and a.value = 'true' and schaffe.is_current(a.valid_from, a.valid_to)
        )
      $$;

    insert into schaffe.attribute_definitions (key, label, value_type, description) values
      ('out_of_office', 'Out of office', 'boolean', 'Any longer absence except parental leave, from the first to the last day of validity. Never record a reason, e.g. illness or pregnancy.')
    on conflict (key) do nothing;

    -- whether a logged row of the four tables tells something colleagues must not see
    create function schaffe.tells_private(data jsonb) returns boolean
      language sql stable
      set search_path = pg_catalog
      as $$
        select coalesce(
          $1 ->> 'valid_from' > current_date::text or $1 ->> 'valid_to' >= current_date::text or $1 ->> 'end_date' >= current_date::text
          or $1 ->> 'end_reason' is not null or $1 ->> 'attribute_key' in ${CONFIDENTIAL}, false)
      $$;

    drop policy change_log_confidential_attributes on audit.change_log;
    drop policy person_attributes_confidential on schaffe.person_attributes;

    create policy person_attributes_confidential on schaffe.person_attributes as restrictive for select
      to schaffe_employee, schaffe_service
      using (${seesAll('person_id')}
        or (attribute_key not in ${CONFIDENTIAL}
          and (valid_from <= current_date or valid_from <= (select p.start_date from schaffe.people p where p.id = person_id))));
    create policy memberships_planned on schaffe.memberships as restrictive for select
      to schaffe_employee, schaffe_service
      using (valid_from <= current_date or valid_from <= (select p.start_date from schaffe.people p where p.id = person_id) or ${seesAll('person_id')});
    create policy reporting_lines_planned on schaffe.reporting_lines as restrictive for select
      to schaffe_employee, schaffe_service
      using (valid_from <= current_date or valid_from <= (select p.start_date from schaffe.people p where p.id = person_id) or ${seesAll('person_id')});
    create policy change_log_confidential on audit.change_log as restrictive for select
      to schaffe_employee, schaffe_service
      using (table_name not in (${VIEWS.map((v) => `'${v}'`).join(', ')})
        or ${seesAll('subject_person_id')}
        or (not schaffe.tells_private(old_data) and not schaffe.tells_private(new_data)));

    -- reads the complete log also for the service role, and returns nothing planned
    alter function api.directory_as_of(timestamptz) security definer;

    -- The masked columns make the views read-only for Postgres, so HR's writes go through this trigger, with the rights of
    -- the caller. Not supported on these views: upserts (on conflict).
    create function schaffe.write_through_view() returns trigger
      language plpgsql
      set search_path = pg_catalog
      as $$
      declare
        n jsonb := to_jsonb(new);
        o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
        cols text;
      begin
        select string_agg(quote_ident(a.attname), ', ') into cols
        from pg_attribute a
        where a.attrelid = format('schaffe.%I', tg_table_name)::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
          and case when tg_op = 'UPDATE' then n -> a.attname is distinct from o -> a.attname else n -> a.attname <> 'null' end;
        if tg_op = 'INSERT' then
          execute format('insert into schaffe.%1$I (%2$s) select %2$s from jsonb_populate_record(null::schaffe.%1$I, $1) returning id', tg_table_name, cols)
            into new.id using n;
        elsif cols is not null then
          execute format('update schaffe.%1$I set (%2$s) = (select %2$s from jsonb_populate_record(null::schaffe.%1$I, $1)) where id = $2', tg_table_name, cols)
            using n, old.id;
        end if;
        execute format('select * from api.%I where id = $1', tg_table_name) into new using new.id;
        return new;
      end $$;
  `.replaceAll('?', String.raw`\?`));
  await knex.raw(viewsSql(true));
  for (const v of VIEWS) {
    await knex.raw(`create trigger ${v}_write instead of insert or update on api.${v} for each row execute function schaffe.write_through_view()`);
  }
}

/** Back to 20261001000001: the person and the direct line manager see leave and retirement, everyone sees other plans. Deletes other absences. */
export async function down(knex: Knex): Promise<void> {
  const RESTRICTED = `('parental_leave', 'retirement_date')`;
  const mayRead = (person: string) => `${person} = (select schaffe.current_person_id()) or schaffe.is_solid_manager_of((select schaffe.current_person_id()), ${person})`;
  for (const v of VIEWS) await knex.raw(`drop trigger ${v}_write on api.${v}`);
  await knex.raw('drop view api.people'); // a replaced view cannot lose a column
  await knex.raw(viewsSql(false));
  await knex.raw(`
    drop policy change_log_confidential on audit.change_log;
    drop policy reporting_lines_planned on schaffe.reporting_lines;
    drop policy memberships_planned on schaffe.memberships;
    drop policy person_attributes_confidential on schaffe.person_attributes;
    create policy person_attributes_confidential on schaffe.person_attributes as restrictive for select
      to schaffe_employee, schaffe_service
      using (attribute_key not in ${RESTRICTED} or ${mayRead('person_id')});
    create policy change_log_confidential_attributes on audit.change_log as restrictive for select
      to schaffe_employee, schaffe_service
      using (table_name <> 'person_attributes'
        or (coalesce(old_data ->> 'attribute_key', '') not in ${RESTRICTED} and coalesce(new_data ->> 'attribute_key', '') not in ${RESTRICTED})
        or ${mayRead('subject_person_id')});
    alter function api.directory_as_of(timestamptz) security invoker;
    drop function schaffe.write_through_view(), schaffe.tells_private(jsonb), schaffe.my_transitive_report_ids(), schaffe.is_absent(uuid);
    delete from schaffe.attribute_definitions where key = 'out_of_office';
    grant select on api.people to schaffe_employee, schaffe_hr, schaffe_service;
    grant insert, update, delete on api.people to schaffe_hr;
    comment on view api.people is 'People (employees + contractors) with computed status, primary org unit, solid-line manager.';
  `);
}
