import type { Knex } from 'knex';

/** A workplace may belong to a legal entity of its own, and may have one before anybody looked up the coordinates. */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    alter table schaffe.workplaces
      add column legal_entity text check (btrim(legal_entity) <> ''),
      alter column latitude drop not null,
      alter column longitude drop not null,
      add constraint workplaces_coordinates_check check ((latitude is null) = (longitude is null));
    create or replace view api.workplaces with (security_invoker = true) as
      select name, latitude, longitude, legal_entity from schaffe.workplaces;
    comment on view api.workplaces is 'Coordinates and legal entity of the workplaces named in people.location. HR writes.';
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    drop view api.workplaces;
    delete from schaffe.workplaces where latitude is null;
    alter table schaffe.workplaces
      drop constraint workplaces_coordinates_check,
      drop column legal_entity,
      alter column latitude set not null,
      alter column longitude set not null;
    create view api.workplaces with (security_invoker = true) as select name, latitude, longitude from schaffe.workplaces;
    comment on view api.workplaces is 'Coordinates of the workplaces named in people.location. HR writes.';
    grant select on api.workplaces to schaffe_employee, schaffe_hr, schaffe_service;
    grant insert, update, delete on api.workplaces to schaffe_hr;
  `);
}
