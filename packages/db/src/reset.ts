import type { Knex } from 'knex';

/**
 * Drop everything the migrations created inside this database (schemas + knex bookkeeping).
 * Roles are cluster-wide and extensions are shared → both are kept; the migrations re-create them idempotently.
 */
export async function resetDatabase(knex: Knex): Promise<void> {
  await knex.raw(`
    drop schema if exists api cascade;
    drop schema if exists app_private cascade;
    drop schema if exists audit cascade;
    drop schema if exists kollege cascade;
    drop table if exists public.knex_migrations;
    drop table if exists public.knex_migrations_lock;
  `);
}
