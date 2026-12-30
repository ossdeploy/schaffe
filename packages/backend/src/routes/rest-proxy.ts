/**
 * ALL /api/rest/* → POSTGREST_URL/* with a short-lived HS256 JWT minted for the caller.
 * Request and response bodies are streamed (no buffering, no JSON parsing in the BFF), except the API description at `/api/rest/`.
 */
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest, FastifySchema } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import type { Env } from '../env.js';
import { AuthError, type Principal } from '../lib/auth.js';
import { errors } from '../schemas.js';

export const REST_PREFIX = '/api/rest';

const FORWARD_REQUEST_HEADERS = [
  'accept',
  'content-type',
  'prefer',
  'range',
  'range-unit',
  'content-profile',
  'accept-profile',
  'if-match',
  'if-none-match',
] as const;
const FORWARD_RESPONSE_HEADERS = ['content-type', 'content-range', 'location', 'preference-applied', 'content-location', 'etag'] as const;
const BODYLESS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const unauthorized = (reply: FastifyReply, message = 'authentication required', signIn = '') =>
  reply
    .code(401)
    .header('WWW-Authenticate', `Bearer realm="schaffe"${signIn}`)
    .send({ statusCode: 401, error: 'Unauthorized', message });

/** Authenticates or sends 401 (returns null in that case). */
export async function requirePrincipal(ctx: AppContext, request: FastifyRequest, reply: FastifyReply): Promise<Principal | null> {
  // tells AI assistants where to sign in
  const signIn = /^\/mcp(?:[/?]|$)/.test(request.url) ? `, resource_metadata="${ctx.env.PUBLIC_BASE_URL}/.well-known/oauth-protected-resource/mcp"` : '';
  try {
    const principal = await ctx.auth.authenticate(request);
    if (!principal) {
      await unauthorized(reply, undefined, signIn);
      return null;
    }
    if (principal.impersonator && !BODYLESS.has(request.method)) {
      await reply.code(403).send({ statusCode: 403, error: 'Forbidden', message: `You are viewing Schaffe as ${principal.name}. Nothing can be changed.` });
      return null;
    }
    return principal;
  } catch (err) {
    if (err instanceof AuthError) {
      await unauthorized(reply, err.message, signIn);
      return null;
    }
    throw err;
  }
}

/** PostgREST describes itself at its internal address: put in the one clients use. */
export function dataApiSpec(spec: object, env: Pick<Env, 'PUBLIC_BASE_URL'>): object {
  const base = new URL(env.PUBLIC_BASE_URL);
  return {
    ...spec,
    info: { title: 'Schaffe data API', version: '1', description: 'All data of the app, as far as the caller may see and change it. Filters, sorting and paging: https://docs.postgrest.org' },
    host: base.host,
    schemes: [base.protocol.slice(0, -1)],
    basePath: REST_PREFIX,
    securityDefinitions: { bearerAuth: { type: 'apiKey', in: 'header', name: 'Authorization', description: '`Bearer <token>`; not needed in a browser that is signed in' } },
    security: [{ bearerAuth: [] }],
  };
}

const docResponses = {
  200: z.unknown().describe('PostgREST response, passed through (JSON array/object, CSV, OpenAPI, …)'),
  201: z.unknown().describe('Created (POST); `Location` header is rewritten to /api/rest/…'),
  204: z.null().describe('No content (PATCH/DELETE without return=representation)'),
  206: z.unknown().describe('Partial content (Range / Prefer: count=exact) with `Content-Range`'),
  400: z.unknown().describe('PostgREST error (bad filter, check/cycle violation 23514, …)'),
  401: errors[401],
  403: z.unknown().describe('PostgREST permission denied (e.g. schaffe_employee writing) or CSRF failure'),
  404: z.unknown().describe('Unknown relation'),
  409: z.unknown().describe('Unique (23505) / exclusion (23P01) violation'),
  500: errors[500],
  502: errors[502],
};

export const restProxyRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  const upstream = new URL(ctx.env.POSTGREST_URL);

  // raw passthrough: do not parse bodies, hand the request stream to fetch
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', (_request, payload, done) => done(null, payload));

  const handler = async (request: FastifyRequest, reply: FastifyReply) => {
    const principal = await requirePrincipal(ctx, request, reply);
    if (!principal) return reply;

    const rest = request.raw.url?.slice(REST_PREFIX.length) || '/';
    const target = new URL(rest.startsWith('/') ? rest : `/${rest}`, upstream);
    if (target.origin !== upstream.origin) {
      return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'invalid path' });
    }

    const headers = new Headers();
    for (const name of FORWARD_REQUEST_HEADERS) {
      const value = request.headers[name];
      if (typeof value === 'string') headers.set(name, value);
      else if (Array.isArray(value)) headers.set(name, value.join(', '));
    }
    headers.set('authorization', `Bearer ${ctx.auth.postgrestToken(principal)}`);

    const hasBody = !BODYLESS.has(request.method) && request.body instanceof Readable;
    const init: RequestInit & { duplex?: 'half' } = { method: request.method, headers, redirect: 'manual' };
    if (hasBody) {
      init.body = Readable.toWeb(request.body as Readable) as unknown as ReadableStream;
      init.duplex = 'half';
    }
    const abort = new AbortController();
    // client went away before we finished → cancel the upstream request (response 'close' without 'finish')
    reply.raw.on('close', () => {
      if (!reply.raw.writableFinished) abort.abort();
    });
    init.signal = abort.signal;

    let res: Response;
    try {
      res = await fetch(target, init);
    } catch (err) {
      request.log.error({ err: err instanceof Error ? err.message : String(err), target: target.pathname }, 'PostgREST request failed');
      return reply.code(502).send({ statusCode: 502, error: 'Bad Gateway', message: 'PostgREST is not reachable' });
    }

    reply.code(res.status);
    for (const name of FORWARD_RESPONSE_HEADERS) {
      let value = res.headers.get(name);
      if (!value) continue;
      if ((name === 'location' || name === 'content-location') && value.startsWith('/')) value = `${REST_PREFIX}${value}`;
      reply.header(name, value);
    }
    if (!res.body || request.method === 'HEAD' || res.status === 204 || res.status === 304) {
      await res.body?.cancel();
      return reply.send();
    }
    if (request.method === 'GET' && target.pathname === '/' && res.ok) return reply.send(dataApiSpec((await res.json()) as object, ctx.env));
    return reply.send(Readable.fromWeb(res.body as unknown as WebReadableStream));
  };

  const schema: FastifySchema & { hide?: boolean } = {
    tags: ['rest'],
    summary: 'PostgREST proxy (schema api)',
    description:
      'Every method and path under /api/rest is forwarded to PostgREST (`/api/rest/people?limit=20` → `${POSTGREST_URL}/people?limit=20`) ' +
      'with a 5-minute HS256 JWT `{role, sub: personId ?? "oidc:"+sub, email, name, groups}` minted from the session (cached per session). ' +
      'Forwarded request headers: Accept, Content-Type, Prefer, Range, Range-Unit, Content-Profile, Accept-Profile, If-Match, If-None-Match. ' +
      'Returned: status, body (streamed), Content-Type, Content-Range, Location, Preference-Applied. ' +
      'Auth: session cookie (state-changing requests need `X-Requested-With: schaffe`) or `Authorization: Bearer` ' +
      '(OIDC access token in oidc mode, PostgREST JWT in mock mode). See PostgREST docs for filters/ordering/pagination.',
    security: [{ cookieAuth: [] }, { bearerAuth: [] }],
    response: docResponses,
  };
  for (const url of [REST_PREFIX, `${REST_PREFIX}/*`]) {
    app.route({
      method: ['GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      url,
      schema: url === REST_PREFIX ? { ...schema, hide: true } : schema,
      handler,
    });
  }
};
