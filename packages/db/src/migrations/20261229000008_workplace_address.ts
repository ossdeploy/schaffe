import type { Knex } from 'knex';

/** Postal address of a workplace. */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    alter table schaffe.workplaces add column address text check (btrim(address) <> '');
    create or replace view api.workplaces with (security_invoker = true) as
      select name, latitude, longitude, legal_entity, address from schaffe.workplaces;
    comment on view api.workplaces is 'Address, coordinates and legal entity of the workplaces named in people.location. HR writes.';
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    drop view api.workplaces;
    alter table schaffe.workplaces drop column address;
    create view api.workplaces with (security_invoker = true) as select name, latitude, longitude, legal_entity from schaffe.workplaces;
    comment on view api.workplaces is 'Coordinates and legal entity of the workplaces named in people.location. HR writes.';
    grant select on api.workplaces to schaffe_employee, schaffe_hr, schaffe_service;
    grant insert, update, delete on api.workplaces to schaffe_hr;
  `);
}
