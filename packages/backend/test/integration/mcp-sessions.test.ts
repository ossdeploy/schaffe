import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signPostgrestJwt } from '../../src/lib/jwt.js';
import { createKnex, SessionStore } from '../../src/lib/sessions.js';
import { CSRF, cookieHeader, cookiesFrom, hasLiveEnv, testApp } from '../helpers/app.js';

const MCP_HEADERS = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };

describe.skipIf(!hasLiveEnv)('/mcp mount (live stack)', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await testApp();
  });
  afterAll(async () => {
    await app?.close();
  });

  it('requires auth', async () => {
    const res = await app.inject({ method: 'POST', url: '/mcp', headers: MCP_HEADERS, payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
    expect(res.statusCode).toBe(401);
  });

  it('lists tools with a bearer token and calls one with a session', async () => {
    if (!app.schaffe.mcpMounted) {
      console.warn('@schaffe/mcp/http not built — skipping MCP call assertions');
      return;
    }
    const token = signPostgrestJwt(process.env.PGRST_JWT_SECRET!, { role: 'schaffe_service', sub: 'service:test' }, 60);
    const list = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { ...MCP_HEADERS, authorization: `Bearer ${token}` },
      payload: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    });
    expect(list.statusCode, list.body).toBe(200);
    const names = (list.json().result.tools as Array<{ name: string }>).map((t) => t.name);
    expect(names).toContain('search');

    const login = await app.inject({ method: 'POST', url: '/api/auth/mock-login', headers: CSRF, payload: { email: 'employee@blackforest-sensors.example' } });
    const cookie = cookieHeader(cookiesFrom(login));
    const call = { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'search', arguments: { q: 'Mia Schulz' } } };
    const noCsrf = await app.inject({ method: 'POST', url: '/mcp', headers: { ...MCP_HEADERS, cookie }, payload: call });
    expect(noCsrf.statusCode).toBe(403);
    const res = await app.inject({ method: 'POST', url: '/mcp', headers: { ...MCP_HEADERS, ...CSRF, cookie }, payload: call });
    expect(res.statusCode, res.body).toBe(200);
    expect(JSON.stringify(res.json().result)).toContain('Mia Schulz');
  });

  it('is not registered when the MCP module is unavailable', async () => {
    const noMcp = await testApp({}, { mcpHandler: null });
    try {
      expect(noMcp.schaffe.mcpMounted).toBe(false);
      expect((await noMcp.inject({ method: 'POST', url: '/mcp', payload: {} })).statusCode).toBe(404);
      const health = await noMcp.inject({ method: 'GET', url: '/api/health' });
      expect(health.json().mcp).toBe(false);
    } finally {
      await noMcp.close();
    }
  });
});

describe.skipIf(!hasLiveEnv)('SessionStore (live DB)', () => {
  const db = hasLiveEnv ? createKnex(process.env.DATABASE_URL!) : (null as never);
  afterAll(async () => {
    await db?.destroy();
  });

  const user = { sub: 'test:session-store', personId: null, email: null, name: 'Test', role: 'schaffe_employee' as const, groups: [] };

  it('stores only the hash of the token and slides the expiry', async () => {
    const store = new SessionStore(db, 10 * 60_000, 24 * 3_600_000);
    const { token, session } = await store.create(user, { authMode: 'mock' });
    try {
      expect(session.id).not.toBe(token);
      expect(await db('app_private.sessions').where({ id: token }).first()).toBeUndefined();
      // pretend the session was last touched 5 minutes ago
      await db('app_private.sessions').where({ id: session.id }).update({ expires_at: db.raw("now() + interval '5 minutes'") });
      const got = await store.get(token);
      expect(got).not.toBeNull();
      expect(got!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 9 * 60_000);
    } finally {
      await store.delete(session.id);
    }
  });

  it('caps the sliding expiry at the absolute max age', async () => {
    const store = new SessionStore(db, 60 * 60_000, 2 * 3_600_000);
    const { token, session } = await store.create(user, { authMode: 'mock' });
    try {
      await db('app_private.sessions')
        .where({ id: session.id })
        .update({ created_at: db.raw("now() - interval '110 minutes'"), expires_at: db.raw("now() + interval '1 minute'") });
      const got = await store.get(token);
      expect(got!.expiresAt.getTime()).toBeLessThanOrEqual(got!.createdAt.getTime() + 2 * 3_600_000);
      expect(got!.expiresAt.getTime()).toBeLessThan(Date.now() + 11 * 60_000);
    } finally {
      await store.delete(session.id);
    }
  });

  it('expired sessions are invisible and removed by cleanup', async () => {
    const store = new SessionStore(db, 10 * 60_000, 24 * 3_600_000);
    const { token, session } = await store.create(user, { authMode: 'mock' });
    await db('app_private.sessions').where({ id: session.id }).update({ expires_at: db.raw("now() - interval '1 second'") });
    expect(await store.get(token)).toBeNull();
    expect(await store.cleanupExpired()).toBeGreaterThanOrEqual(1);
    expect(await db('app_private.sessions').where({ id: session.id }).first()).toBeUndefined();
  });
});
