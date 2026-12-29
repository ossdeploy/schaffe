import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildApp, type BuildAppOptions } from '../../src/app.js';
import { loadEnv, type Env } from '../../src/env.js';

/**
 * Integration tests need the live stack (`pnpm mock:db`) and the backend credentials; `pnpm test` runs vitest
 * through the credentials `with-env` wrapper. Without DATABASE_URL the integration suites are skipped.
 */
export const hasLiveEnv = Boolean(process.env.DATABASE_URL && process.env.PGRST_JWT_SECRET && process.env.SESSION_SECRET);

export function testEnv(overrides: Record<string, string> = {}): Env {
  return loadEnv({ ...process.env, LOG_LEVEL: 'silent', NODE_ENV: 'test', AUTH_MODE: 'mock', SESSION_COOKIE_NAME: 'schaffe_session', PUBLIC_BASE_URL: 'http://localhost:6744', ...overrides });
}

export async function testApp(overrides: Record<string, string> = {}, opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  const app = await buildApp(testEnv(overrides), { logger: false, sessionCleanupIntervalMs: 0, ...opts });
  await app.ready();
  return app;
}

/** `name=value` pairs from Set-Cookie headers (ignores cleared cookies). */
export function cookiesFrom(res: LightMyRequestResponse): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of res.cookies as Array<{ name: string; value: string; maxAge?: number; expires?: Date }>) {
    if (c.value === '' || (c.expires && c.expires.getTime() < Date.now())) continue;
    out[c.name] = c.value;
  }
  return out;
}

export const cookieHeader = (cookies: Record<string, string>): string =>
  Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');

export const CSRF = { 'x-requested-with': 'schaffe' };
