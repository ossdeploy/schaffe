import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Knex } from 'knex';
import { POSTGREST_CONTAINER, jwtSecret, postgrestUrl } from './env.js';
import { serviceJwt } from './jwt.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function probe(): Promise<boolean> {
  try {
    const res = await fetch(`${postgrestUrl()}/people?limit=1&select=id`, {
      headers: { Authorization: `Bearer ${serviceJwt(jwtSecret())}` },
      signal: AbortSignal.timeout(3000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function waitReady(timeoutMs: number): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await probe()) return true;
    await sleep(500);
  }
  return false;
}

/**
 * NOTIFY pgrst 'reload schema' and wait until PostgREST serves `api.people`. PostgREST may still be in its
 * connection back-off (e.g. on the very first run, before schaffe_authenticator existed) → restart it once.
 */
export async function reloadPostgrest(knex: Knex): Promise<void> {
  await knex.raw(`notify pgrst, 'reload schema'`);
  if (await waitReady(10_000)) {
    console.log(`PostgREST ready at ${postgrestUrl()}`);
    return;
  }
  console.log(`PostgREST not ready yet — restarting ${POSTGREST_CONTAINER}`);
  await promisify(execFile)('docker', ['restart', POSTGREST_CONTAINER]);
  if (!(await waitReady(60_000))) throw new Error(`PostgREST at ${postgrestUrl()} did not become ready`);
  console.log(`PostgREST ready at ${postgrestUrl()}`);
}
