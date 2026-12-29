import type { Knex } from 'knex';

/** Parts of the app HR can switch off (/admin/settings). Off hides them in the app; data and permissions stay as they are. */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    create table schaffe.features (
      id uuid primary key default gen_random_uuid(),
      key text not null unique check (key in ('growth_talks', 'okrs', 'goals', 'trainings', 'positions', 'job_titles')),
      enabled boolean not null default true,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    insert into schaffe.features (key) values ('growth_talks'), ('okrs'), ('goals'), ('trainings'), ('positions'), ('job_titles');
    create trigger features_set_updated_at before update on schaffe.features
      for each row execute function schaffe.set_updated_at();
    create trigger features_audit after insert or update or delete on schaffe.features
      for each row execute function audit.log_change('id');

    alter table schaffe.features enable row level security;
    create policy features_read on schaffe.features for select to schaffe_employee, schaffe_hr, schaffe_service using (true);
    create policy features_hr_update on schaffe.features for update to schaffe_hr using (true) with check (true);
    grant select on schaffe.features to schaffe_employee, schaffe_hr, schaffe_service;
    grant update (enabled) on schaffe.features to schaffe_hr;

    create view api.features with (security_invoker = true) as select key, enabled from schaffe.features;
    comment on view api.features is 'Parts of the app that are switched on. Everyone reads, HR switches. Not an access control.';
    grant select on api.features to schaffe_employee, schaffe_hr, schaffe_service;
    grant update (enabled) on api.features to schaffe_hr;
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    drop view api.features;
    drop table schaffe.features;
  `);
}
