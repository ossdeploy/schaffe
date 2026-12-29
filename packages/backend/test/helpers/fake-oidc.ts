/**
 * Minimal in-test OpenID Provider (Keycloak-like) on 127.0.0.1:<random>: discovery, JWKS, authorize (auto-consent
 * for the configured user), token (client_secret_basic/post + PKCE S256 verification), userinfo, end_session.
 */
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';

export interface FakeUser {
  sub: string;
  email: string;
  name: string;
  groups: string[];
  /** default true */
  emailVerified?: boolean;
}

interface PendingCode {
  clientId: string;
  redirectUri: string;
  challenge: string;
  nonce: string | undefined;
  scope: string;
  user: FakeUser;
}

export interface FakeOidc {
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** user the next /authorize call logs in */
  setUser(user: FakeUser): void;
  /** mint an access token like the IdP would (for bearer tests) */
  accessToken(user: FakeUser, overrides?: Record<string, unknown>): Promise<string>;
  /** observed token requests (to assert PKCE was used) */
  tokenRequests: URLSearchParams[];
  close(): Promise<void>;
}

const json = (res: http.ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

const readBody = (req: http.IncomingMessage) =>
  new Promise<string>((resolve) => {
    let data = '';
    req.on('data', (c: Buffer) => (data += c.toString()));
    req.on('end', () => resolve(data));
  });

export async function startFakeOidc(opts: { clientId?: string; clientSecret?: string; publicClient?: boolean } = {}): Promise<FakeOidc> {
  const clientId = opts.clientId ?? 'schaffe';
  const clientSecret = opts.clientSecret ?? 'test-client-secret-0123456789';
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
  const codes = new Map<string, PendingCode>();
  const accessTokens = new Map<string, FakeUser>();
  const tokenRequests: URLSearchParams[] = [];
  let user: FakeUser = { sub: 'u-1', email: 'user@example.com', name: 'User', groups: [] };

  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}/realms/test`;

  const sign = (claims: Record<string, unknown>, ttl = 300) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key', typ: 'JWT' })
      .setIssuer(issuer)
      .setIssuedAt()
      .setExpirationTime(typeof claims.exp === 'number' ? claims.exp : `${ttl}s`)
      .sign(privateKey);

  const accessToken = async (u: FakeUser, overrides: Record<string, unknown> = {}) => {
    const token = await sign({
      sub: u.sub,
      aud: 'account',
      azp: clientId,
      typ: 'Bearer',
      email: u.email,
      email_verified: u.emailVerified ?? true,
      name: u.name,
      groups: u.groups,
      ...overrides,
    });
    accessTokens.set(token, u);
    return token;
  };

  server.on('request', async (req, res) => {
    const url = new URL(req.url ?? '/', issuer);
    const path = url.pathname.replace('/realms/test', '');
    try {
      if (path === '/.well-known/openid-configuration') {
        return json(res, 200, {
          issuer,
          authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
          token_endpoint: `${issuer}/protocol/openid-connect/token`,
          userinfo_endpoint: `${issuer}/protocol/openid-connect/userinfo`,
          jwks_uri: `${issuer}/protocol/openid-connect/certs`,
          end_session_endpoint: `${issuer}/protocol/openid-connect/logout`,
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
          authorization_response_iss_parameter_supported: true,
        });
      }
      if (path === '/protocol/openid-connect/certs') return json(res, 200, { keys: [jwk] });
      if (path === '/protocol/openid-connect/auth') {
        const p = url.searchParams;
        if (p.get('client_id') !== clientId) return json(res, 400, { error: 'invalid_client' });
        if (p.get('response_type') !== 'code') return json(res, 400, { error: 'unsupported_response_type' });
        if (p.get('code_challenge_method') !== 'S256' || !p.get('code_challenge')) {
          return json(res, 400, { error: 'invalid_request', error_description: 'PKCE S256 required' });
        }
        const redirectUri = p.get('redirect_uri') ?? '';
        const code = crypto.randomBytes(16).toString('hex');
        codes.set(code, {
          clientId,
          redirectUri,
          challenge: p.get('code_challenge')!,
          nonce: p.get('nonce') ?? undefined,
          scope: p.get('scope') ?? '',
          user,
        });
        const target = new URL(redirectUri);
        target.searchParams.set('code', code);
        target.searchParams.set('state', p.get('state') ?? '');
        target.searchParams.set('session_state', 'fake-session');
        target.searchParams.set('iss', issuer);
        res.writeHead(302, { location: target.href });
        return res.end();
      }
      if (path === '/protocol/openid-connect/token' && req.method === 'POST') {
        const form = new URLSearchParams(await readBody(req));
        tokenRequests.push(form);
        let id = form.get('client_id');
        let secret = form.get('client_secret');
        const basic = /^Basic (.+)$/.exec(req.headers.authorization ?? '');
        if (basic) {
          const [i, s] = Buffer.from(basic[1]!, 'base64').toString().split(':').map(decodeURIComponent);
          id = i ?? null;
          secret = s ?? null;
        }
        if (id !== clientId || secret !== (opts.publicClient ? null : clientSecret)) return json(res, 401, { error: 'invalid_client' });
        const pending = codes.get(form.get('code') ?? '');
        codes.delete(form.get('code') ?? '');
        if (!pending || form.get('grant_type') !== 'authorization_code') return json(res, 400, { error: 'invalid_grant' });
        if (form.get('redirect_uri') !== pending.redirectUri) return json(res, 400, { error: 'invalid_grant', error_description: 'redirect_uri' });
        const verifier = form.get('code_verifier') ?? '';
        if (crypto.createHash('sha256').update(verifier).digest('base64url') !== pending.challenge) {
          return json(res, 400, { error: 'invalid_grant', error_description: 'PKCE verification failed' });
        }
        const u = pending.user;
        const idToken = await sign({ sub: u.sub, aud: clientId, azp: clientId, nonce: pending.nonce, email: u.email, email_verified: u.emailVerified ?? true, name: u.name, groups: u.groups });
        return json(res, 200, {
          access_token: await accessToken(u),
          token_type: 'Bearer',
          expires_in: 300,
          id_token: idToken,
          scope: pending.scope,
        });
      }
      if (path === '/protocol/openid-connect/userinfo') {
        const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
        const u = accessTokens.get(token);
        if (!u) return json(res, 401, { error: 'invalid_token' });
        return json(res, 200, { sub: u.sub, email: u.email, email_verified: u.emailVerified ?? true, name: u.name, groups: u.groups, preferred_username: u.email });
      }
      if (path === '/protocol/openid-connect/logout') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        return res.end('logged out');
      }
      json(res, 404, { error: 'not_found' });
    } catch (err) {
      json(res, 500, { error: String(err) });
    }
  });

  return {
    issuer,
    clientId,
    clientSecret,
    setUser: (u) => {
      user = u;
    },
    accessToken,
    tokenRequests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
