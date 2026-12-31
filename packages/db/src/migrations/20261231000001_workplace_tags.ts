import type { Knex } from 'knex';

/** Free tags of a workplace, for example "Production plant" or a business line. */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    alter table schaffe.workplaces add column tags text[] not null default '{}'
      check (array_position(tags, null) is null and array_position(tags, '') is null and cardinality(tags) <= 50);
    create or replace view api.workplaces with (security_invoker = true) as
      select name, latitude, longitude, legal_entity, address, tags from schaffe.workplaces;
    comment on view api.workplaces is 'Address, coordinates, legal entity and tags of the workplaces named in people.location. HR writes.';
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    drop view api.workplaces;
    alter table schaffe.workplaces drop column tags;
    create view api.workplaces with (security_invoker = true) as select name, latitude, longitude, legal_entity, address from schaffe.workplaces;
    comment on view api.workplaces is 'Address, coordinates and legal entity of the workplaces named in people.location. HR writes.';
    grant select on api.workplaces to schaffe_employee, schaffe_hr, schaffe_service;
    grant insert, update, delete on api.workplaces to schaffe_hr;
  `);
}
