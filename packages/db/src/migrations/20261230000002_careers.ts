import type { Knex } from 'knex';

/**
 * Positions: links to the ads instead of the boards of the XML feeds, and whether outsiders see a position on the career page.
 * Everything stays internal and the career page is switched off until HR changes it.
 */
const LEADS_UNIT = `(org_unit_id in (select schaffe.my_led_unit_ids()) or org_unit_id in (select schaffe.my_led_subunit_ids()))`;

/** What a lead may change; `unpublished` is the part that only HR may switch. */
const policies = (unpublished: string) => {
  const draft = `(status = 'draft' and ${unpublished} and ${LEADS_UNIT})`;
  return `
    create policy positions_lead_insert on schaffe.positions for insert to schaffe_employee with check (${draft});
    create policy positions_lead_update on schaffe.positions for update to schaffe_employee using (${draft}) with check (${draft});
    create policy positions_lead_delete on schaffe.positions for delete to schaffe_employee using (${draft});

    create view api.positions with (security_invoker = true) as
    select
      p.id, p.title, p.org_unit_id, p.hiring_manager_id, p.worker_type, p.location, p.country_code, p.description,
      p.target_start_date, p.status, p.opened_on, p.filled_by_person_id, p.job_url, p.contact_email,
      ${unpublished.includes('boards') ? 'p.boards' : 'p.ads, p.external'}, p.created_at, p.updated_at,
      (select u.name from schaffe.org_units u where u.id = p.org_unit_id) as org_unit_name,
      (select u.code from schaffe.org_units u where u.id = p.org_unit_id) as org_unit_code,
      (select m.display_name from schaffe.people m where m.id = p.hiring_manager_id) as hiring_manager_name,
      (select f.display_name from schaffe.people f where f.id = p.filled_by_person_id) as filled_by_name,
      schaffe.request_role() = 'schaffe_hr' or (schaffe.request_role() = 'schaffe_employee' and ${draft}) as can_edit
    from schaffe.positions p; -- single table + scalar subqueries → auto-updatable
    comment on view api.positions is 'Open positions (HR, unit leads and the hiring manager also see drafts and closed ones).';
    grant select on api.positions to schaffe_employee, schaffe_hr, schaffe_service;
    grant insert, update, delete on api.positions to schaffe_employee, schaffe_hr;
  `;
};

const DROP = `
  drop view api.positions;
  drop policy positions_lead_insert on schaffe.positions;
  drop policy positions_lead_update on schaffe.positions;
  drop policy positions_lead_delete on schaffe.positions;
`;

export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    ${DROP}
    alter table schaffe.positions drop constraint positions_publishable;

    create function schaffe.valid_ads(ads jsonb) returns boolean
      language sql immutable set search_path = pg_catalog
      as $$
        select case when jsonb_typeof(ads) <> 'array' then false else
          not exists (
            select from jsonb_array_elements(ads) a
            where jsonb_typeof(a) <> 'object'
              or coalesce(jsonb_typeof(a -> 'board'), '') <> 'string' or btrim(a ->> 'board') = '' or char_length(a ->> 'board') > 60
              or coalesce(jsonb_typeof(a -> 'url'), '') not in ('string', 'null') or (a ->> 'url') !~ '^https://[^[:space:]]+$'
              or a - 'board' - 'url' <> '{}')
          and jsonb_array_length(ads) = (select count(distinct lower(btrim(a ->> 'board'))) from jsonb_array_elements(ads) a)
        end
      $$;
    create function pg_temp.boards_to_ads(boards text[]) returns jsonb
      language sql immutable
      as $$
        select coalesce(jsonb_agg(jsonb_build_object('board', case b when 'linkedin' then 'LinkedIn' when 'stepstone' then 'StepStone' else 'Indeed' end, 'url', null)), '[]')
        from unnest(boards) b
      $$;
    -- a change of type, not an update: it leaves no entry in the change log
    alter table schaffe.positions alter column boards drop default;
    alter table schaffe.positions alter column boards type jsonb using pg_temp.boards_to_ads(boards::text[]);
    alter table schaffe.positions rename column boards to ads;
    alter table schaffe.positions alter column ads set default '[]',
      add constraint positions_ads check (schaffe.valid_ads(ads)),
      add column external boolean not null default false,
      add constraint positions_external check (not external or (btrim(coalesce(description, '')) <> ''
        and btrim(coalesce(location, '')) <> '' and (job_url is not null or contact_email is not null)));
    comment on column schaffe.positions.ads is 'Where HR has published it: [{board, url}], url null until known.';
    comment on column schaffe.positions.external is 'While it is open, it is on the public career page.';
    drop type schaffe.job_board;
    ${policies(`ads = '[]' and not external`)}

    alter table schaffe.features drop constraint features_key_check,
      add constraint features_key_check check (key in ('growth_talks', 'okrs', 'goals', 'trainings', 'positions', 'job_titles', 'careers'));
    insert into schaffe.features (key, enabled) values ('careers', false);
  `);
}

/** Boards other than the three known ones, and all links, are lost; so is the choice where a rule of before is not met. */
export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    delete from schaffe.features where key = 'careers';
    alter table schaffe.features drop constraint features_key_check,
      add constraint features_key_check check (key in ('growth_talks', 'okrs', 'goals', 'trainings', 'positions', 'job_titles'));

    ${DROP}
    create type schaffe.job_board as enum ('linkedin', 'stepstone', 'indeed');
    grant usage on type schaffe.job_board to schaffe_employee, schaffe_hr, schaffe_service;
    create function pg_temp.ads_to_boards(ads jsonb) returns schaffe.job_board[]
      language sql immutable
      as $$
        select coalesce(array_agg(lower(a ->> 'board')::schaffe.job_board), '{}') from jsonb_array_elements(ads) a
        where lower(a ->> 'board') in ('linkedin', 'stepstone', 'indeed')
      $$;
    alter table schaffe.positions drop constraint positions_external, drop column external, drop constraint positions_ads, alter column ads drop default;
    alter table schaffe.positions rename column ads to boards;
    alter table schaffe.positions alter column boards type schaffe.job_board[] using
      case when char_length(btrim(coalesce(description, ''))) >= 100 and job_url is not null and contact_email is not null
        and btrim(coalesce(location, '')) <> '' and country_code is not null then pg_temp.ads_to_boards(boards) else '{}' end;
    alter table schaffe.positions alter column boards set default '{}',
      add constraint positions_publishable check (boards = '{}' or (
        char_length(btrim(coalesce(description, ''))) >= 100 and job_url is not null and contact_email is not null
        and btrim(coalesce(location, '')) <> '' and country_code is not null));
    drop function schaffe.valid_ads(jsonb);
    ${policies(`boards = '{}'`)}
  `);
}
