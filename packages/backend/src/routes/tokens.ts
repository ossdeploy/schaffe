/**
 * Access tokens, and the two ways a program gets one after a click in the browser (page /connect):
 *   - command line: device flow (RFC 8628), the person compares a short code;
 *   - AI assistants (MCP): authorization code + PKCE with self-registered clients (RFC 6749, 7591, 8414, 9728).
 * Who the person is comes from the normal sign-in, so the identity provider needs no settings for it.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { clientFrom, clientIdFor, isAllowedRedirect, matchesRedirect, pkceMatches } from '../lib/oauth-client.js';
import type { Session } from '../lib/sessions.js';
import { type AccessToken, DEFAULT_TOKEN_DAYS, type TokenUser } from '../lib/tokens.js';
import { errors } from '../schemas.js';
import { requirePrincipal } from './rest-proxy.js';

const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const label = z.string().trim().min(1).max(100);

const tokenSchema = z
  .object({ id: z.uuid(), kind: z.enum(['personal', 'cli', 'mcp']), name: z.string(), createdAt: z.string(), lastUsedAt: z.string().nullable(), expiresAt: z.string() })
  .meta({ example: { id: '6f1c2a8e-3b7d-4c55-9a51-0d2e8f4b7c10', kind: 'personal', name: 'Nightly export', createdAt: '2026-12-30T10:00:00.000Z', lastUsedAt: null, expiresAt: '2027-03-30T10:00:00.000Z' } });
const createdSchema = tokenSchema.extend({ token: z.string().describe('Shown only here') });
const oauthError = z.object({ error: z.string(), error_description: z.string().optional() }).meta({ example: { error: 'invalid_grant' } });
const oauthToken = z
  .object({ access_token: z.string(), token_type: z.literal('Bearer'), expires_in: z.number().int() })
  .meta({ example: { access_token: 'schaffe_…', token_type: 'Bearer', expires_in: 7776000 } });

const publicToken = (t: AccessToken): z.infer<typeof tokenSchema> => ({
  id: t.id,
  kind: t.kind,
  name: t.label,
  createdAt: t.createdAt.toISOString(),
  lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
  expiresAt: t.expiresAt.toISOString(),
});
const userOf = (s: Session): TokenUser => ({ sub: s.sub, personId: s.personId, email: s.email, name: s.name, role: s.role, groups: s.groups, authMode: s.authMode });

export const tokenRoutes: FastifyPluginAsyncZod<{ ctx: AppContext }> = async (app, { ctx }) => {
  const { env, auth } = ctx;
  const { tokens } = auth;
  const base = env.PUBLIC_BASE_URL;
  const resource = `${base}/mcp`;
  const failures = { 400: errors[400], 401: errors[401], 403: errors[403], 500: errors[500] };
  const cookieOnly = { tags: ['tokens'], security: [{ cookieAuth: [] }] };

  /** Only a person in the browser: a token must not create or list others. */
  async function requireSession(request: FastifyRequest, reply: FastifyReply): Promise<Session | null> {
    const principal = await requirePrincipal(ctx, request, reply);
    if (!principal) return null;
    if (principal.session && !principal.impersonator) return principal.session;
    reply.code(403).send({ statusCode: 403, error: 'Forbidden', message: 'only possible in the browser, not with a token' });
    return null;
  }

  // OAuth clients send forms
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body, done) => done(null, Object.fromEntries(new URLSearchParams(body as string))));

  // ─── own tokens ────────────────────────────────────────────────────────
  app.get('/api/access-tokens', { schema: { ...cookieOnly, summary: 'List my access tokens', response: { 200: z.array(tokenSchema), ...failures } } }, async (request, reply) => {
    const session = await requireSession(request, reply);
    return session ? (await tokens.list(session.sub)).map(publicToken) : reply;
  });

  app.post(
    '/api/access-tokens',
    {
      schema: {
        ...cookieOnly,
        summary: 'Create an access token',
        description: 'It may do what its owner may do in the app, except manage access tokens. Send it as `Authorization: Bearer <token>`.',
        body: z.object({ name: label, days: z.number().int().min(1).max(365).default(DEFAULT_TOKEN_DAYS) }).meta({ example: { name: 'Nightly export', days: 90 } }),
        response: { 201: createdSchema, ...failures },
      },
    },
    async (request, reply) => {
      const session = await requireSession(request, reply);
      if (!session) return reply;
      const { token, row } = await tokens.create(userOf(session), 'personal', request.body.name, request.body.days);
      request.log.info({ sub: session.sub, token: row.id }, 'access token created');
      return reply.code(201).send({ ...publicToken(row), token });
    },
  );

  app.delete(
    '/api/access-tokens/:id',
    {
      schema: {
        tags: ['tokens'],
        security: [{ cookieAuth: [] }, { bearerAuth: [] }],
        summary: 'Revoke an access token',
        description: 'Effective with the next request. A token may revoke itself: `current`.',
        params: z.object({ id: z.union([z.uuid(), z.literal('current')]) }),
        response: { 204: z.null().describe('Revoked'), 404: errors[404], ...failures },
      },
    },
    async (request, reply) => {
      const self = request.params.id === 'current';
      const principal = await requirePrincipal(ctx, request, reply);
      if (!principal) return reply;
      if (!self && !principal.session) return reply.code(403).send({ statusCode: 403, error: 'Forbidden', message: 'only possible in the browser, not with a token' });
      const id = self ? principal.tokenId : request.params.id;
      if (!id || !(await tokens.revoke(principal.sub, id))) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: 'no such access token' });
      return reply.code(204).send(null);
    },
  );

  // ─── the click in the browser ──────────────────────────────────────────
  const params = z.object({ code: z.string().max(100) });
  const requestSchema = z
    .object({ kind: z.enum(['cli', 'mcp']), name: z.string().describe('What the program calls itself; not verified'), goesTo: z.string().nullable().describe('Where the browser goes next') })
    .meta({ example: { kind: 'cli', name: 'Schaffe CLI on laptop', goesTo: null } });
  const gone = { statusCode: 404, error: 'Not Found', message: 'This request has expired or was already answered.' };

  app.get('/api/oauth/requests/:code', { schema: { ...cookieOnly, summary: 'A program that asks for access', params, response: { 200: requestSchema, 404: errors[404], ...failures } } }, async (request, reply) => {
    if (!(await requireSession(request, reply))) return reply;
    const r = await tokens.pending(request.params.code);
    if (!r) return reply.code(404).send(gone);
    const target = r.redirect_uri ? new URL(r.redirect_uri) : null;
    return { kind: r.kind, name: r.label, goesTo: target && (target.host || target.protocol) };
  });

  app.post(
    '/api/oauth/requests/:code',
    {
      schema: {
        ...cookieOnly,
        summary: 'Allow or deny it',
        params,
        body: z.object({ allow: z.boolean() }).meta({ example: { allow: true } }),
        response: { 200: z.object({ redirectUrl: z.string().nullable() }).meta({ example: { redirectUrl: null } }), 404: errors[404], ...failures },
      },
    },
    async (request, reply) => {
      const session = await requireSession(request, reply);
      if (!session) return reply;
      const done = await tokens.decide(request.params.code, request.body.allow ? userOf(session) : null);
      if (!done) return reply.code(404).send(gone);
      request.log.info({ sub: session.sub, kind: done.request.kind, allow: request.body.allow }, 'access of a program decided');
      if (!done.request.redirect_uri) return { redirectUrl: null };
      const url = new URL(done.request.redirect_uri);
      if (done.authorizationCode) url.searchParams.set('code', done.authorizationCode);
      else url.searchParams.set('error', 'access_denied');
      if (done.request.state) url.searchParams.set('state', done.request.state);
      url.searchParams.set('iss', base);
      return { redirectUrl: url.href };
    },
  );

  // ─── OAuth ─────────────────────────────────────────────────────────────
  const open = { tags: ['oauth'], security: [] };

  app.get('/.well-known/oauth-authorization-server', { schema: { ...open, summary: 'OAuth server metadata (RFC 8414)', response: { 200: z.record(z.string(), z.unknown()) } } }, async () => ({
    issuer: base,
    authorization_endpoint: `${base}/api/oauth/authorize`,
    token_endpoint: `${base}/api/oauth/token`,
    registration_endpoint: `${base}/api/oauth/register`,
    device_authorization_endpoint: `${base}/api/oauth/device`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', DEVICE_GRANT],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    authorization_response_iss_parameter_supported: true,
  }));

  for (const url of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
    app.get(url, { schema: { ...open, summary: 'Where to sign in for /mcp (RFC 9728)', response: { 200: z.record(z.string(), z.unknown()) } } }, async () => ({
      resource,
      authorization_servers: [base],
      bearer_methods_supported: ['header'],
      resource_name: 'Schaffe',
    }));
  }

  app.post(
    '/api/oauth/device',
    {
      schema: {
        ...open,
        summary: 'Start the sign-in of the command line (RFC 8628)',
        body: z.object({ client_name: label.default('Command line') }).meta({ example: { client_name: 'Schaffe CLI on laptop' } }),
        response: {
          200: z
            .object({ device_code: z.string(), user_code: z.string(), verification_uri: z.string(), verification_uri_complete: z.string(), expires_in: z.number(), interval: z.number() })
            .meta({ example: { device_code: '…', user_code: 'BCDF-GHJK', verification_uri: 'https://schaffe.ossdeploy.com/connect', verification_uri_complete: 'https://schaffe.ossdeploy.com/connect?code=BCDF-GHJK', expires_in: 600, interval: 3 } }),
          400: errors[400],
          500: errors[500],
        },
      },
    },
    async (request) => {
      const { code, deviceCode } = await tokens.startDevice(request.body.client_name);
      return { device_code: deviceCode, user_code: code, verification_uri: `${base}/connect`, verification_uri_complete: `${base}/connect?code=${code}`, expires_in: 600, interval: 3 };
    },
  );

  app.post(
    '/api/oauth/register',
    {
      schema: {
        ...open,
        summary: 'Register an AI assistant (RFC 7591)',
        description: 'Public clients only, no secret. Redirects go to https, to the same computer, or to a known desktop app.',
        body: z
          .object({ client_name: label.default('AI assistant'), redirect_uris: z.array(z.string().max(500)).min(1).max(5) })
          .loose()
          .meta({ example: { client_name: 'Claude Code', redirect_uris: ['http://localhost:3118/callback'] } }),
        response: { 201: z.record(z.string(), z.unknown()), 400: z.union([oauthError, errors[400]]), 500: errors[500] },
      },
    },
    async (request, reply) => {
      const { client_name: name, redirect_uris: redirectUris } = request.body;
      if (!redirectUris.every(isAllowedRedirect)) return reply.code(400).send({ error: 'invalid_redirect_uri' });
      return reply.code(201).send({
        client_id: clientIdFor({ name, redirectUris }, env.SESSION_SECRET),
        client_name: name,
        redirect_uris: redirectUris,
        grant_types: ['authorization_code'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      });
    },
  );

  app.get(
    '/api/oauth/authorize',
    {
      schema: {
        ...open,
        summary: 'Start the sign-in of an AI assistant',
        description: 'Leads to the page /connect, where the person allows it.',
        querystring: z
          .object({
            client_id: z.string().max(4000),
            redirect_uri: z.string().max(500),
            response_type: z.string().optional(),
            code_challenge: z.string().max(128).optional(),
            code_challenge_method: z.string().optional(),
            state: z.string().max(2000).optional(),
            resource: z.string().optional(),
          })
          .loose(),
        response: { 302: z.null().describe('To /connect, or back to the client with `error`'), 400: errors[400], 500: errors[500] },
      },
    },
    async (request, reply) => {
      const q = request.query;
      const client = clientFrom(q.client_id, env.SESSION_SECRET);
      // no redirect here: the address is not one we may trust
      if (!client || !matchesRedirect(client.redirectUris, q.redirect_uri)) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'unknown client_id or redirect_uri; register again' });
      }
      const fail = (error: string) => {
        const url = new URL(q.redirect_uri);
        url.searchParams.set('error', error);
        if (q.state) url.searchParams.set('state', q.state);
        return reply.redirect(url.href, 302);
      };
      if (q.response_type !== 'code') return fail('unsupported_response_type');
      if (q.code_challenge_method !== 'S256' || !q.code_challenge) return fail('invalid_request');
      if (q.resource && q.resource.replace(/\/$/, '') !== resource && q.resource.replace(/\/$/, '') !== base) return fail('invalid_target');
      const code = await tokens.startAuthorization({ label: client.name, client_id: q.client_id, redirect_uri: q.redirect_uri, state: q.state ?? null, code_challenge: q.code_challenge });
      return reply.redirect(`${base}/connect?code=${code}`, 302);
    },
  );

  app.post(
    '/api/oauth/token',
    {
      schema: {
        ...open,
        summary: 'Exchange a device code or an authorization code for an access token',
        body: z
          .object({
            grant_type: z.string(),
            device_code: z.string().optional(),
            code: z.string().optional(),
            code_verifier: z.string().optional(),
            client_id: z.string().optional(),
            redirect_uri: z.string().optional(),
          })
          .loose()
          .meta({ example: { grant_type: DEVICE_GRANT, device_code: '…' } }),
        response: { 200: oauthToken, 400: z.union([oauthError, errors[400]]), 500: errors[500] },
      },
    },
    async (request, reply) => {
      const b = request.body;
      const fail = (error: string) => reply.code(400).send({ error });
      let r;
      if (b.grant_type === DEVICE_GRANT) {
        r = b.device_code ? await tokens.bySecret('cli', b.device_code) : null;
        if (!r) return fail('expired_token');
        if (r.status === 'pending') return fail('authorization_pending');
      } else if (b.grant_type === 'authorization_code') {
        r = b.code ? await tokens.bySecret('mcp', b.code) : null;
        if (!r || r.client_id !== b.client_id || r.redirect_uri !== b.redirect_uri || !b.code_verifier || !pkceMatches(b.code_verifier, r.code_challenge!)) return fail('invalid_grant');
      } else return fail('unsupported_grant_type');
      if (!(await tokens.consume(r.code))) return fail('invalid_grant');
      if (r.status !== 'approved' || !r.approved_by) return fail('access_denied');
      const { token } = await tokens.create(r.approved_by, r.kind, r.label);
      return { access_token: token, token_type: 'Bearer' as const, expires_in: DEFAULT_TOKEN_DAYS * 86_400 };
    },
  );
};
