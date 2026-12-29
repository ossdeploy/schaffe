/**
 * Dev-only fallback (SCHAFFE_DEV_DIRECT=1): run the SPA without the backend.
 *
 * - mints a PostgREST JWT once at startup via `pnpm -s local:jwt schaffe_hr` (repo root)
 * - proxies /api/rest/* straight to PostgREST (http://127.0.0.1:6742) with that token
 * - stubs /api/auth/config (mock mode), /api/me (hr.admin@ demo user), mock-login and logout
 *   (one in-memory session shared by all browsers: starts signed in, logout → 401, mock-login → signed in)
 *
 * Never used in production builds (`apply: 'serve'`).
 */
import { execSync } from 'node:child_process';
import path from 'node:path';
import type { Plugin, ProxyOptions } from 'vite';
import { MOCK_USERS } from '@schaffe/shared';

export const POSTGREST_DIRECT_URL = process.env.SCHAFFE_POSTGREST_URL ?? 'http://127.0.0.1:6742';

interface JwtClaims {
  sub: string;
  email?: string;
  name?: string;
  role: string;
  groups?: string[];
}

export function mintDevToken(repoRoot: string): { token: string; claims: JwtClaims } {
  const token = execSync('pnpm -s local:jwt schaffe_hr', { cwd: repoRoot, encoding: 'utf8' }).trim().split('\n').pop()!;
  const payload = token.split('.')[1];
  if (!payload) throw new Error(`local:jwt returned no JWT: ${token}`);
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as JwtClaims;
  return { token, claims };
}

export function directProxy(token: string): Record<string, ProxyOptions> {
  return {
    '^/api/rest(?:/|$)': {
      target: POSTGREST_DIRECT_URL,
      changeOrigin: true,
      rewrite: (p) => p.replace(/^\/api\/rest/, '') || '/',
      headers: { Authorization: `Bearer ${token}` },
    },
  };
}

export function directStubs(claims: JwtClaims): Plugin {
  const me = {
    sub: claims.sub,
    personId: claims.sub,
    email: claims.email ?? 'hr.admin@blackforest-sensors.example',
    name: claims.name ?? 'Lena Hoffmann',
    role: claims.role,
    groups: claims.groups ?? [],
  };
  const config = {
    mode: 'mock',
    displayName: 'OSS Deploy',
    // every demo user is listed, but the stub session is always the schaffe_hr token's user
    mockUsers: MOCK_USERS.map((u) => ({ email: u.email, name: u.name, role: u.role })),
  };
  // in-memory "session": starts signed in; logout → /api/me 401 until mock-login
  let signedIn = true;
  return {
    name: 'schaffe-dev-direct',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0];
        const json = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(body));
        };
        if (url === '/api/auth/config') return json(200, config);
        if (url === '/api/me') return signedIn ? json(200, me) : json(401, { message: 'Not signed in' });
        if (url === '/api/auth/mock-login') {
          signedIn = true;
          return json(200, me);
        }
        if (url === '/api/auth/logout') {
          signedIn = false;
          return json(200, { redirectUrl: '/login' });
        }
        if (url === '/api/health') return json(200, { ok: true, devDirect: true });
        next();
      });
    },
  };
}

export const repoRootFrom = (dir: string) => path.resolve(dir, '../..');
