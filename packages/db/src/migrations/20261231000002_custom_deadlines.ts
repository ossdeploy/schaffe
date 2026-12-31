import type { Knex } from 'knex';

/** Deadlines beside the four processes, with a title and a short description. HR sets them, everybody sees them. */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    create table schaffe.custom_deadlines (
      id uuid primary key default gen_random_uuid(),
      title text not null check (btrim(title) <> '' and length(title) <= 200),
      description text check (btrim(description) <> '' and length(description) <= 1000),
      starts_on date,
      due_on date not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      constraint custom_deadlines_end_after_start check (due_on >= starts_on)
    );
    create trigger custom_deadlines_set_updated_at before update on schaffe.custom_deadlines
      for each row execute function schaffe.set_updated_at();
    alter table schaffe.custom_deadlines enable row level security;
    create policy custom_deadlines_read on schaffe.custom_deadlines for select to schaffe_employee using (true);
    create policy custom_deadlines_hr on schaffe.custom_deadlines for all to schaffe_hr using (true) with check (true);
    create view api.custom_deadlines with (security_invoker = true) as
      select id, title, description, starts_on, due_on from schaffe.custom_deadlines;
    comment on view api.custom_deadlines is 'Deadlines with a title of their own, for the whole company. HR sets them.';
    grant select on schaffe.custom_deadlines, api.custom_deadlines to schaffe_employee, schaffe_hr;
    grant insert, update, delete on schaffe.custom_deadlines, api.custom_deadlines to schaffe_hr;
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw('drop view api.custom_deadlines; drop table schaffe.custom_deadlines');
}
