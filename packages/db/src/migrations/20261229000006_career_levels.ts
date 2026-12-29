import type { Knex } from 'knex';

/**
 * Career ladder: the levels of a job, lowest first, as they precede it in people.job_title ("Senior Backend Engineer").
 * The level '' is the plain title. Everyone reads, HR replaces the whole list with api.set_career_levels.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(String.raw`
    create table schaffe.career_levels (
      id uuid primary key default gen_random_uuid(),
      name text not null unique check (name = btrim(name) and length(name) <= 50),
      sort_order integer not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
    insert into schaffe.career_levels (name, sort_order)
      select name, i from unnest(array['Intern', 'Working Student', 'Junior', '', 'Senior', 'Lead', 'Staff', 'Principal']) with ordinality as l (name, i);
    create trigger career_levels_set_updated_at before update on schaffe.career_levels
      for each row execute function schaffe.set_updated_at();
    create trigger career_levels_audit after insert or update or delete on schaffe.career_levels
      for each row execute function audit.log_change('id');
    alter table schaffe.career_levels enable row level security;
    create policy career_levels_read on schaffe.career_levels for select to schaffe_employee, schaffe_hr, schaffe_service using (true);
    create policy career_levels_hr on schaffe.career_levels to schaffe_hr using (true) with check (true);
    create view api.career_levels with (security_invoker = true) as select name, sort_order from schaffe.career_levels;
    comment on view api.career_levels is 'Levels that precede a job in people.job_title, lowest first; the empty name is the plain title.';
    grant select on schaffe.career_levels, api.career_levels to schaffe_employee, schaffe_hr, schaffe_service;
    grant insert, update, delete on schaffe.career_levels to schaffe_hr;

    create function api.set_career_levels(names text[]) returns void
      language plpgsql set search_path = pg_catalog
      as $$
      begin
        if array_position(names, '') is null or array_position(names, null) is not null then
          raise exception 'the list needs the plain title (an empty name) and no nulls' using errcode = '22023';
        end if;
        delete from schaffe.career_levels where name <> all (names);
        insert into schaffe.career_levels as c (name, sort_order)
          select l.name, l.i from unnest(names) with ordinality as l (name, i)
          on conflict (name) do update set sort_order = excluded.sort_order where c.sort_order <> excluded.sort_order;
      end $$;
    comment on function api.set_career_levels(text[]) is 'Replace the career levels, lowest first. HR only.';
    revoke execute on function api.set_career_levels(text[]) from public;
    grant execute on function api.set_career_levels(text[]) to schaffe_hr;
  `.replaceAll('?', String.raw`\?`));
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw('drop function api.set_career_levels(text[]); drop view api.career_levels; drop table schaffe.career_levels');
}
