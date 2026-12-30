import { MOCK_USERS } from '@schaffe/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { AuthError, OIDC_TX_COOKIE, type Principal } from '../lib/auth.js';
import { LOGIN_TRANSACTION_MAX_AGE_S, type LoginTransaction } from '../lib/oidc.js';
import { sanitizeReturnTo } from '../lib/return-to.js';
import { maySignIn, roleFromGroups } from '../lib/roles.js';
import type { Session } from '../lib/sessions.js';
import {
  authConfigSchema,
  callbackQuerySchema,
  errors,
  loginQuerySchema,
  logoutResponseSchema,
  meSchema,
  mockLoginBodySchema,
  mockLoginResponseSchema,
  redirectSchema,
} from '../schemas.js';

export function meFromPrincipal(p: Principal): z.infer<typeof meSchema> {
  return {
    sub: p.sub,
    personId: p.personId,
    email: p.email,
    name: p.name,
    role: p.role,
    isAdmin: p.isAdmin,
    groups: p.groups,
    authMethod: p.kind,
    expiresAt: p.session ? p.session.expiresAt.toISOString() : null,
    impersonator: p.impersonator ? { name: p.impersonator.name ?? p.impersonator.email, endsAt: p.impersonator.endsAt.toISOString() } : null,
  };
}

/** Response of the mock login (mock users are never admins). */
function meFromSession(s: Session): z.infer<typeof meSchema> {
  return {
    sub: s.sub,
    personId: s.personId,
    email: s.email,
    name: s.name,
    role: s.role,
    isAdmin: false,
    groups: s.groups,
    authMethod: 'session',
    expiresAt: s.expiresAt.toISOString(),
    impersonator: null,
  };
}

const encodeTx = (tx: LoginTransaction): string => Buffer.from(JSON.stringify(tx)).toString('base64url');
function decodeTx(value: string): LoginTransaction | null {
  try {
    const tx = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as LoginTransaction;
    if (typeof tx.state !== 'string' || typeof tx.nonce !== 'string' || typeof tx.codeVerifier !== 'string') return null;
    if (typeof tx.iat !== 'number' || Date.now() - tx.iat > LOGIN_TRANSACTION_MAX_AGE_S * 1000) return null;
    return tx;
  } catch {
    return null;
  }
}

export const authRoutes: FastifyPluginAsyncZod<{ ctx: AppContext }> = async (app, { ctx }) => {
  const { env, auth, oidc } = ctx;
  const loginPage = `${env.PUBLIC_BASE_URL}/login`;
  const txCookieOptions = { ...auth.cookieOptions(LOGIN_TRANSACTION_MAX_AGE_S), path: env.OIDC_CALLBACK_PATH };

  app.get(
    '/api/auth/config',
    {
      schema: {
        tags: ['auth'],
        summary: 'Login configuration for the SPA',
        description: 'Which login mode is active, the label for the SSO button and (mock mode) the demo users.',
        response: { 200: authConfigSchema, 500: errors[500] },
      },
    },
    async () => ({
      mode: env.AUTH_MODE,
      displayName: env.AUTH_MODE === 'oidc' ? env.OIDC_DISPLAY_NAME : 'Demo users',
      loginUrl: '/api/auth/login',
      ...(env.AUTH_MODE === 'mock'
        ? {
            mockUsers: MOCK_USERS.map((u) => ({
              email: u.email,
              name: u.name,
              role: u.role,
              jobTitle: u.jobTitle,
              description: u.description,
            })),
          }
        : {}),
    }),
  );

  app.get(
    '/api/auth/login',
    {
      schema: {
        tags: ['auth'],
        summary: 'Start the login',
        description:
          'oidc: 302 to the IdP authorization endpoint (authorization code + PKCE S256, state + nonce kept in a short-lived ' +
          'signed httpOnly cookie). mock: 302 to the SPA login page. `returnTo` must be a relative path, anything else becomes `/`.',
        querystring: loginQuerySchema,
        response: { 302: redirectSchema, 400: errors[400], 500: errors[500], 503: errors[503] },
      },
    },
    async (request, reply) => {
      const returnTo = sanitizeReturnTo(request.query.returnTo);
      if (env.AUTH_MODE !== 'oidc' || !oidc) {
        return reply.redirect(`${loginPage}?returnTo=${encodeURIComponent(returnTo)}`, 302);
      }
      let login;
      try {
        login = await oidc.buildLoginUrl(returnTo);
      } catch (err) {
        request.log.error({ err }, 'OIDC discovery failed');
        return reply.code(503).send({ statusCode: 503, error: 'Service Unavailable', message: 'identity provider discovery failed' });
      }
      reply.setCookie(OIDC_TX_COOKIE, encodeTx(login.transaction), txCookieOptions);
      return reply.redirect(login.url, 302);
    },
  );

  app.get(
    env.OIDC_CALLBACK_PATH,
    {
      schema: {
        tags: ['auth'],
        summary: 'OIDC redirect URI',
        description:
          `Registered at the IdP as \`\${PUBLIC_BASE_URL}${env.OIDC_CALLBACK_PATH}\`. Verifies state, nonce and PKCE, creates the ` +
          'server-side session (cookie `schaffe_session`) and redirects to `returnTo`. On any failure it redirects to ' +
          '`/login?error=<code>` (codes: `login_expired`, `idp_error`, `login_failed`, `not_allowed`, `not_enabled`).',
        querystring: callbackQuerySchema,
        response: { 302: redirectSchema, 500: errors[500] },
      },
    },
    async (request, reply) => {
      const fail = (code: string) => {
        reply.clearCookie(OIDC_TX_COOKIE, { path: env.OIDC_CALLBACK_PATH });
        return reply.redirect(`${loginPage}?error=${code}`, 302);
      };
      if (env.AUTH_MODE !== 'oidc' || !oidc) return fail('not_enabled');
      const raw = request.cookies[OIDC_TX_COOKIE];
      const unsigned = raw ? request.unsignCookie(raw) : null;
      const tx = unsigned?.valid && unsigned.value ? decodeTx(unsigned.value) : null;
      if (!tx) return fail('login_expired');
      const query = Object.fromEntries(
        Object.entries(request.query as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string'),
      );
      if (query.error) {
        request.log.warn({ idpError: query.error }, 'IdP returned an error on the callback');
        return fail('idp_error');
      }
      let identity;
      try {
        identity = await oidc.handleCallback(query, tx);
      } catch (err) {
        request.log.warn({ err: err instanceof Error ? { name: err.name, message: err.message } : String(err) }, 'OIDC callback failed');
        return fail('login_failed');
      }
      if (!maySignIn(identity.groups, env)) {
        await auth.tokens.revokeAll(identity.sub);
        return fail('not_allowed');
      }
      const personId = await auth.sessions.findPersonIdByEmail(identity.email);
      const user = { sub: identity.sub, personId, email: identity.email, name: identity.name, role: roleFromGroups(identity.groups, env), groups: identity.groups };
      await auth.tokens.refreshUser({ ...user, authMode: 'oidc' });
      const { token, session } = await auth.sessions.create(
        user,
        { idToken: identity.idToken, authMode: 'oidc' },
      );
      request.log.info({ sub: session.sub, personId, role: session.role }, 'OIDC login');
      reply.clearCookie(OIDC_TX_COOKIE, { path: env.OIDC_CALLBACK_PATH });
      auth.setSessionCookie(reply, token);
      return reply.redirect(`${env.PUBLIC_BASE_URL}${sanitizeReturnTo(tx.returnTo)}`, 302);
    },
  );

  app.post(
    '/api/auth/mock-login',
    {
      schema: {
        tags: ['auth'],
        summary: 'Demo login (AUTH_MODE=mock only)',
        description:
          'Logs in as one of the MOCK_USERS (role taken from that list) and sets the `schaffe_session` cookie. ' +
          'Requires `X-Requested-With: schaffe` (CSRF). 404 when AUTH_MODE=oidc.',
        headers: z.object({ 'x-requested-with': z.string().optional().describe('must be `schaffe` (CSRF protection)') }).loose(),
        body: mockLoginBodySchema,
        response: { 200: mockLoginResponseSchema, 400: errors[400], 403: errors[403], 404: errors[404], 500: errors[500] },
      },
    },
    async (request, reply) => {
      if (env.AUTH_MODE !== 'mock') {
        return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: 'mock login is disabled (AUTH_MODE=oidc)' });
      }
      const email = request.body.email.toLowerCase();
      const user = MOCK_USERS.find((u) => u.email === email);
      if (!user) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'unknown demo user (see GET /api/auth/config)' });
      }
      // replace an existing session instead of stacking them up
      const existing = auth.sessionToken(request);
      if (existing) auth.jwtCache.delete(`s:${await auth.sessions.deleteByToken(existing)}`);
      const personId = await auth.sessions.findPersonIdByEmail(user.email);
      const { token, session } = await auth.sessions.create(
        { sub: `mock:${user.email}`, personId, email: user.email, name: user.name, role: user.role, groups: [] },
        { authMode: 'mock' },
      );
      request.log.info({ sub: session.sub, personId, role: session.role }, 'mock login');
      auth.setSessionCookie(reply, token);
      return { me: meFromSession(session), returnTo: sanitizeReturnTo(request.body.returnTo) };
    },
  );

  app.post(
    '/api/auth/logout',
    {
      schema: {
        tags: ['auth'],
        summary: 'Log out',
        description:
          'Deletes the server-side session and clears the cookie. Returns where the browser should navigate next: the IdP ' +
          '`end_session_endpoint` with `id_token_hint` + `post_logout_redirect_uri=${PUBLIC_BASE_URL}/login` (oidc, RP-initiated ' +
          'logout) or `/login` (mock). Requires `X-Requested-With: schaffe` (CSRF). Idempotent.',
        headers: z.object({ 'x-requested-with': z.string().optional().describe('must be `schaffe` (CSRF protection)') }).loose(),
        response: { 200: logoutResponseSchema, 403: errors[403], 500: errors[500] },
      },
    },
    async (request, reply) => {
      const token = auth.sessionToken(request);
      const session = token ? await auth.sessions.get(token) : null;
      if (token) auth.jwtCache.delete(`s:${await auth.sessions.deleteByToken(token)}`);
      auth.clearSessionCookie(reply);
      let redirectUrl = loginPage;
      if (env.AUTH_MODE === 'oidc' && oidc && session?.authMode === 'oidc') {
        try {
          redirectUrl = (await oidc.endSessionUrl(session.idToken)) ?? loginPage;
        } catch (err) {
          request.log.warn({ err }, 'could not build end_session URL');
        }
      }
      return { redirectUrl };
    },
  );

  app.get(
    '/api/me',
    {
      schema: {
        tags: ['auth'],
        summary: 'Current user',
        description: 'Session cookie or `Authorization: Bearer` (OIDC access token in oidc mode, PostgREST JWT in mock mode).',
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        response: { 200: meSchema, 401: errors[401], 500: errors[500] },
      },
    },
    async (request, reply) => {
      let principal: Principal | null;
      try {
        principal = await auth.authenticate(request);
      } catch (err) {
        if (err instanceof AuthError) return reply.code(401).send({ statusCode: 401, error: 'Unauthorized', message: err.message });
        throw err;
      }
      if (!principal) return reply.code(401).send({ statusCode: 401, error: 'Unauthorized', message: 'authentication required' });
      return meFromPrincipal(principal);
    },
  );
};
