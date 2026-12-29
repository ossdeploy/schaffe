/** Job description per person (Markdown), as an attribute: HR writes it, everyone reads it, erasure removes it. */
import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    insert into schaffe.attribute_definitions (key, label, value_type, description) values
      ('job_description', 'Job description', 'text', 'Tasks and responsibilities of this person, in Markdown.')`);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`delete from schaffe.attribute_definitions where key = 'job_description'`);
}
