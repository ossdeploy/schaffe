import type { Knex } from 'knex';

/**
 * Details for two free texts of people: where a workplace (people.location) is on the map, and what a job title
 * (people.job_title) entails. Matched by name, so people keep working without an entry. Everyone reads, HR writes.
 * Remote people have the location "Remote" and their country, which is no workplace.
 */
const TABLES = {
  workplaces: 'latitude numeric(8, 5) not null check (latitude between -90 and 90), longitude numeric(8, 5) not null check (longitude between -180 and 180)',
  job_titles: "description text not null check (btrim(description) <> '')",
};

export async function up(knex: Knex): Promise<void> {
  for (const [table, columns] of Object.entries(TABLES)) {
    await knex.raw(`
      create table schaffe.${table} (
        id uuid primary key default gen_random_uuid(),
        name text not null unique check (btrim(name) <> '' ${table === 'workplaces' ? "and lower(name) <> 'remote'" : ''}),
        ${columns},
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      create trigger ${table}_set_updated_at before update on schaffe.${table}
        for each row execute function schaffe.set_updated_at();
      create trigger ${table}_audit after insert or update or delete on schaffe.${table}
        for each row execute function audit.log_change('id');
      alter table schaffe.${table} enable row level security;
      create policy ${table}_read on schaffe.${table} for select to schaffe_employee, schaffe_hr, schaffe_service using (true);
      create policy ${table}_hr_insert on schaffe.${table} for insert to schaffe_hr with check (true);
      create policy ${table}_hr_update on schaffe.${table} for update to schaffe_hr using (true) with check (true);
      create policy ${table}_hr_delete on schaffe.${table} for delete to schaffe_hr using (true);
      create view api.${table} with (security_invoker = true) as
        select name, ${table === 'workplaces' ? 'latitude, longitude' : 'description'} from schaffe.${table};
      grant select on schaffe.${table}, api.${table} to schaffe_employee, schaffe_hr, schaffe_service;
      grant insert, update, delete on schaffe.${table}, api.${table} to schaffe_hr;
    `);
  }
  await knex.raw(`
    comment on view api.workplaces is 'Coordinates of the workplaces named in people.location. HR writes.';
    comment on view api.job_titles is 'What the job titles in people.job_title entail. HR writes.';
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw('drop view api.workplaces, api.job_titles; drop table schaffe.workplaces, schaffe.job_titles');
}
