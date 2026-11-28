import path from 'node:path';
import { fileURLToPath } from 'node:url';
import knexFactory, { type Knex } from 'knex';
import pg from 'pg';
import { databaseUrl } from './env.js';

// Keep `date` columns as `YYYY-MM-DD` strings (pg would turn them into local-time JS Dates).
pg.types.setTypeParser(pg.types.builtins.DATE, (value: string) => value);

export const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

export const migrationConfig: Knex.MigratorConfig = {
  directory: MIGRATIONS_DIR,
  loadExtensions: ['.ts'],
  tableName: 'knex_migrations',
  schemaName: 'public',
};

export function createKnex(connection: string = databaseUrl()): Knex {
  return knexFactory({ client: 'pg', connection, pool: { min: 0, max: 4 }, migrations: migrationConfig });
}
