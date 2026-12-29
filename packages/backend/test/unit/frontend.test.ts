import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { loadEnv } from '../../src/env.js';

describe('SPA next to the API (FRONTEND_DIR)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schaffe-spa-'));
  let app: FastifyInstance;
  beforeAll(async () => {
    fs.mkdirSync(path.join(dir, 'assets'));
    fs.writeFileSync(path.join(dir, 'index.html'), '<title>Schaffe</title>');
    fs.writeFileSync(path.join(dir, 'assets', 'app-abc.js'), '1');
    const env = loadEnv({
      LOG_LEVEL: 'silent', FRONTEND_DIR: dir, DATABASE_URL: 'postgres://x:x@127.0.0.1:1/x', POSTGREST_URL: 'http://127.0.0.1:1',
      PGRST_JWT_SECRET: 'x'.repeat(32), SESSION_SECRET: 'x'.repeat(32), PUBLIC_BASE_URL: 'https://schaffe.example.com',
      SCORM_BASE_URL: 'https://courses.example.net', AUTH_MODE: 'mock',
    });
    app = await buildApp(env, { mcpHandler: null, sessionCleanupIntervalMs: 0, logger: false });
  });
  afterAll(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true });
  });
  const get = (url: string, accept = 'text/html') => app.inject({ method: 'GET', url, headers: { accept } });

  it('serves index.html for client-side routes, with a CSP that lets the app run', async () => {
    for (const url of ['/', '/people/123?tab=history', '/admin/access', '/apiary']) {
      const res = await get(url);
      expect(res.statusCode, url).toBe(200);
      expect(res.body).toContain('<title>Schaffe</title>');
      expect(res.headers['content-security-policy']).toMatch(/^default-src 'self'.*frame-src https:\/\/courses\.example\.net$/);
      expect(res.headers['cache-control']).toBe('no-cache');
    }
    expect((await get('/assets/app-abc.js', '*/*')).headers['cache-control']).toContain('immutable');
  });

  it('keeps 404 for unknown API paths, missing assets and paths outside the folder', async () => {
    for (const [url, accept] of [['/api/nope', 'text/html'], ['/mcp/nope', 'text/html'], ['/assets/old.js', '*/*'], ['/..%2f..%2fetc%2fpasswd', '*/*']] as const) {
      const res = await get(url, accept);
      expect(res.statusCode, url).toBeGreaterThanOrEqual(400);
      expect(res.headers['content-security-policy']).toMatch(/^default-src 'none'/);
    }
  });
});
