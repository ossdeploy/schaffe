import type { Knex } from 'knex';

/** HR adds a person with their primary unit and manager in one step. A start date in the future means preboarding. */
const SIGNATURE = 'api.add_person(jsonb, uuid, uuid)';

export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    create function api.add_person(person jsonb, org_unit_id uuid default null, manager_id uuid default null) returns uuid
      language plpgsql
      set search_path = pg_catalog
      as $$
      declare
        v_id uuid;
        v_start date := (person ->> 'start_date')::date;
      begin
        if exists (select 1 from schaffe.org_units u where u.id = $2 and (u.valid_from > v_start or u.valid_to < v_start)) then
          raise exception 'The org unit does not exist on %', v_start using errcode = '22023';
        end if;
        insert into schaffe.people (employee_number, given_name, family_name, email, job_title, worker_type, contractor_company, location, country_code, start_date)
          select btrim(p.employee_number), btrim(p.given_name), btrim(p.family_name), btrim(p.email::text)::public.citext, nullif(btrim(p.job_title), ''),
            coalesce(p.worker_type, 'employee'), nullif(btrim(p.contractor_company), ''), nullif(btrim(p.location), ''), p.country_code, p.start_date
          from jsonb_populate_record(null::schaffe.people, $1) p
          returning id into v_id;
        if $2 is not null then
          insert into schaffe.memberships (person_id, org_unit_id, is_primary, valid_from) values (v_id, $2, true, v_start);
        end if;
        if $3 is not null then
          insert into schaffe.reporting_lines (person_id, manager_id, valid_from) values (v_id, $3, v_start);
        end if;
        return v_id;
      end $$;
    comment on function ${SIGNATURE} is 'Creates a person with primary org unit and solid-line manager from their start date on, and returns the id. HR only.';
    revoke execute on function ${SIGNATURE} from public;
    grant execute on function ${SIGNATURE} to schaffe_hr;
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`drop function ${SIGNATURE}`);
}
