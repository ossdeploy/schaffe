import type { Knex } from 'knex';

/**
 * Attributes behind the timeline of a person: parental leave, planned retirement, employment level.
 * The first two say something about family and age, so only the person, their line manager and HR read them,
 * also in the change log (first step of ACC-3, specs/05-access-and-security.md).
 */
const KEYS = `('parental_leave', 'retirement_date')`;
const mayRead = (person: string) =>
  `${person} = (select schaffe.current_person_id()) or schaffe.is_solid_manager_of((select schaffe.current_person_id()), ${person})`;

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    insert into schaffe.attribute_definitions (key, label, value_type, description) values
      ('employment_level', 'Employment level (%)', 'number', 'Contracted working time in percent of full time.'),
      ('parental_leave', 'Parental leave', 'boolean', 'On parental leave from the first to the last day of validity.'),
      ('retirement_date', 'Retirement date', 'date', 'Planned first day of retirement.')
    on conflict (key) do nothing;

    -- restrictive: on top of the policies that let everyone read the directory
    create policy person_attributes_confidential on schaffe.person_attributes as restrictive for select
      to schaffe_employee, schaffe_service
      using (attribute_key not in ${KEYS} or ${mayRead('person_id')});
    create policy change_log_confidential_attributes on audit.change_log as restrictive for select
      to schaffe_employee, schaffe_service
      using (table_name <> 'person_attributes'
        or (coalesce(old_data ->> 'attribute_key', '') not in ${KEYS} and coalesce(new_data ->> 'attribute_key', '') not in ${KEYS})
        or ${mayRead('subject_person_id')});
  `);
}

/** Deletes the recorded leaves and retirement dates; employment_level may have existed before and stays. */
export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    delete from schaffe.attribute_definitions where key in ${KEYS};
    drop policy change_log_confidential_attributes on audit.change_log;
    drop policy person_attributes_confidential on schaffe.person_attributes;
  `);
}
