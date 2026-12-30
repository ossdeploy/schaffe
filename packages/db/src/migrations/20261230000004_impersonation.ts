import type { Knex } from 'knex';

const view = (own: string) => String.raw`
    create or replace view api.growth_talks with (security_invoker = true) as
      select t.id, t.series_id, t.person_id, t.host_id, t.template_id, t.title, t.scheduled_at, t.duration_minutes, t.status, t.completed_at,
        case when r.rel = 'person'${own} or now() >= t.scheduled_at - interval '3 days' then t.person_prep end as person_prep,
        case when r.rel = 'host'${own} or now() >= t.scheduled_at - interval '3 days' then t.host_prep end as host_prep,
        t.shared_notes, t.summary, t.person_ack_at, t.created_at, t.updated_at,
        p.display_name as person_name, p.job_title as person_job_title, h.display_name as host_name, tpl.name as template_name, s.cadence,
        t.status = 'scheduled' and t.scheduled_at < now() - interval '14 days' as is_overdue,
        (select count(*)::integer from schaffe.growth_talk_action_items a where a.talk_id = t.id and a.status = 'open') as open_action_items,
        r.rel as my_relation,
        t.scheduled_at - interval '3 days' as prep_shared_at
      from schaffe.growth_talks t
      cross join lateral (select schaffe.growth_talk_relation(t.person_id, t.host_id) as rel) r
      join schaffe.people p on p.id = t.person_id
      join schaffe.people h on h.id = t.host_id
      join schaffe.growth_talk_templates tpl on tpl.id = t.template_id
      left join schaffe.growth_talk_series s on s.id = t.series_id;`;

/**
 * HR looks at Schaffe as another person sees it (specs/05-access-and-security.md, ACC-7). The JWT is that of the person plus the claim
 * `act` (RFC 8693) with the HR user. What is private towards HR stays private: private notes, preparation that is not shared, private OKRs.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    alter table app_private.sessions
      add column impersonated_person_id uuid references schaffe.people (id) on delete set null,
      add column impersonation_ends_at timestamptz;

    create table schaffe.impersonations (
      id uuid primary key default gen_random_uuid(),
      person_id uuid not null references schaffe.people (id) on delete cascade,
      started_at timestamptz not null default now(),
      ends_at timestamptz not null,
      stopped_at timestamptz
    );
    comment on table schaffe.impersonations is 'HR looked at Schaffe as this person. Who it was is in the change log.';
    create index impersonations_person_id on schaffe.impersonations (person_id);
    alter table schaffe.impersonations enable row level security; -- no policy: only the backend
    create trigger impersonations_audit after insert or update or delete on schaffe.impersonations
      for each row execute function audit.log_change('id');

    create function schaffe.is_impersonated() returns boolean language sql stable set search_path = pg_catalog
      as $$ select schaffe.jwt_claims() -> 'act' is not null $$;

    create policy growth_talk_private_notes_impersonated on schaffe.growth_talk_private_notes as restrictive for select to schaffe_employee, schaffe_hr
      using (not (select schaffe.is_impersonated()));
    create policy okrs_impersonated on schaffe.okrs as restrictive for select to schaffe_employee, schaffe_hr
      using (visibility <> 'private' or not (select schaffe.is_impersonated()));
    -- own entries are otherwise always visible, with the text of preparation and private OKRs in them
    create policy change_log_impersonated on audit.change_log as restrictive for select to schaffe_employee, schaffe_hr
      using (not (select schaffe.is_impersonated()) or (table_name not like 'growth\_talk%' and ((table_name not like 'okr%' and table_name not like 'goal%')
        or schaffe.change_log_okr_id(table_name, row_id, old_data, new_data) in (select g.id from schaffe.okrs g))));
    -- who looked at whom: HR and the person concerned
    create policy change_log_impersonations on audit.change_log as restrictive for select to schaffe_employee, schaffe_hr, schaffe_service
      using (table_name <> 'impersonations' or (select schaffe.is_hr()) or subject_person_id = (select schaffe.current_person_id()));
    ${view(' and not schaffe.is_impersonated()')}
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    ${view('')}
    drop policy change_log_impersonations on audit.change_log;
    drop policy change_log_impersonated on audit.change_log;
    drop policy okrs_impersonated on schaffe.okrs;
    drop policy growth_talk_private_notes_impersonated on schaffe.growth_talk_private_notes;
    drop function schaffe.is_impersonated();
    drop table schaffe.impersonations;
    alter table app_private.sessions drop column impersonated_person_id, drop column impersonation_ends_at;
  `);
}
