import type { Knex } from 'knex';

/**
 * Erases the mood ratings (personal data without a purpose since 20260901000001) from the snapshots in the change log.
 * One-off exception to append-only: no entry is deleted, and `changed_fields` still says that a mood was changed.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    alter table audit.change_log disable trigger change_log_append_only;
    update audit.change_log set old_data = old_data - 'mood', new_data = new_data - 'mood'
      where table_name = 'growth_talks' and (old_data ? 'mood' or new_data ? 'mood');
    alter table audit.change_log enable trigger change_log_append_only;
  `.replaceAll(' ? ', String.raw` \? `));
}

/** The values are gone. */
export async function down(): Promise<void> {}
