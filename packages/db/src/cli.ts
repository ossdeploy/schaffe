/**
 * @schaffe/db CLI (env from ../credentials/.env.local via the root scripts):
 *
 *   migrate      knex migrate:latest + reload PostgREST schema cache
 *   migrate:deploy  the same without waiting for PostgREST (container image: PostgREST starts after the migrations)
 *   rollback     roll back the last migration batch
 *   reset        drop the schaffe/api/audit/app_private schemas, then migrate
 *   seed:mock    insert the Nordlicht Group mock data (expects freshly migrated, empty tables)
 *   reload       NOTIFY pgrst 'reload schema' and wait until PostgREST serves the api
 *   mock         wait for postgres → reset → migrate → seed:mock → reload (what `pnpm mock` runs)
 *   jwt [role] [sub]   print an HS256 JWT for PostgREST (default schaffe_employee, sub = employee@ demo user)
 */
import type { Knex } from 'knex';
import { MOCK_USERS, schaffeRoleSchema } from '@schaffe/shared';
import { jwtSecret } from './env.js';
import { signPostgrestJwt } from './jwt.js';
import { createKnex, migrationConfig } from './knex.js';
import { reloadPostgrest } from './postgrest.js';
import { resetDatabase } from './reset.js';
import { seedMock } from './mock/seed.js';

async function waitForPostgres(knex: Knex, timeoutMs = 60_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    try {
      await knex.raw('select 1');
      return;
    } catch (err) {
      if (Date.now() > until) throw err;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

async function migrate(knex: Knex): Promise<void> {
  const [batch, log] = (await knex.migrate.latest(migrationConfig)) as [number, string[]];
  console.log(log.length ? `Migrated (batch ${batch}): ${log.join(', ')}` : 'Already up to date');
}

async function withKnex(fn: (knex: Knex) => Promise<void>): Promise<void> {
  const knex = createKnex();
  try {
    await fn(knex);
  } finally {
    await knex.destroy();
  }
}

async function jwt(args: string[]): Promise<void> {
  const role = schaffeRoleSchema.parse(args[0] ?? 'schaffe_employee');
  let sub = args[1];
  let email: string | undefined;
  let name: string | undefined;
  if (!sub) {
    const user = role === 'schaffe_hr' ? MOCK_USERS[1] : MOCK_USERS[3];
    email = user.email;
    name = user.name;
    await withKnex(async (knex) => {
      const row = (await knex('schaffe.people').where({ email }).first('id')) as { id: string } | undefined;
      sub = row?.id ?? `service:cli`;
    });
  }
  console.log(signPostgrestJwt(jwtSecret(), { role, sub: sub!, email, name }, 3600 * 8));
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case 'migrate':
      return withKnex(async (knex) => {
        await migrate(knex);
        await reloadPostgrest(knex);
      });
    case 'migrate:deploy':
      return withKnex(async (knex) => {
        await waitForPostgres(knex);
        await migrate(knex);
        await knex.raw(`notify pgrst, 'reload schema'`);
      });
    case 'rollback':
      return withKnex(async (knex) => {
        const [batch, log] = (await knex.migrate.rollback(migrationConfig)) as [number, string[]];
        console.log(log.length ? `Rolled back batch ${batch}: ${log.join(', ')}` : 'Nothing to roll back');
        await knex.raw(`notify pgrst, 'reload schema'`);
      });
    case 'reset':
      return withKnex(async (knex) => {
        await resetDatabase(knex);
        console.log('Dropped schemas schaffe, api, audit, app_private');
        await migrate(knex);
        await reloadPostgrest(knex);
      });
    case 'seed:mock':
      return withKnex(async (knex) => {
        await seedMock(knex);
        await knex.raw(`notify pgrst, 'reload schema'`);
      });
    case 'reload':
      return withKnex(reloadPostgrest);
    case 'mock':
      return withKnex(async (knex) => {
        await waitForPostgres(knex);
        await resetDatabase(knex);
        console.log('Dropped schemas schaffe, api, audit, app_private');
        await migrate(knex);
        await seedMock(knex);
        await reloadPostgrest(knex);
      });
    case 'jwt':
      return jwt(args);
    default:
      throw new Error('Usage: cli.ts <migrate|migrate:deploy|rollback|reset|seed:mock|reload|mock|jwt [role] [sub]>');
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
