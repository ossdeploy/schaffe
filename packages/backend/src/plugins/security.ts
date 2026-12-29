/**
 * Minimal helmet-equivalent security headers + CSRF protection.
 *
 * CSRF rule: every state-changing request (not GET/HEAD/OPTIONS) that does NOT carry an
 * `Authorization: Bearer` header and either carries the session cookie or targets /api/auth/* must
 * send `X-Requested-With: schaffe` or an `Origin` equal to PUBLIC_BASE_URL's origin. Otherwise 403.
 * (Browsers cannot add custom headers cross-site without a CORS preflight, which we never allow.)
 *
 * Host rule: SCORM courses (/scorm/*) are answered on SCORM_BASE_URL only, and nothing else is answered there.
 */
import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import type { Env } from '../env.js';
import { isHttps } from '../env.js';
import { Authenticator, CSRF_HEADER, CSRF_HEADER_VALUE, SESSION_COOKIE } from '../lib/auth.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const securityPlugin = fp<{ env: Env; docsPrefix: string }>(async (app: FastifyInstance, { env, docsPrefix }) => {
  const publicOrigin = new URL(env.PUBLIC_BASE_URL).origin;
  const hsts = isHttps(env);
  const courseHost = env.SCORM_BASE_URL ? new URL(env.SCORM_BASE_URL).host : null;

  app.addHook('onRequest', async (request, reply) => {
    // set on the raw response so hijacked routes (/mcp) get them too
    const res = reply.raw;
    const isCourse = request.url.startsWith('/scorm/');
    if (isCourse !== (request.host === courseHost)) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: 'not found' });
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!isCourse) res.setHeader('X-Frame-Options', 'DENY'); // courses: frame-ancestors in routes/trainings.ts
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    if (hsts) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    // swagger-ui sets its own CSP (staticCSP); everything else is data only
    if (!request.url.startsWith(docsPrefix)) {
      res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    }
    if (request.url.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');

    if (SAFE_METHODS.has(request.method)) return;
    if (Authenticator.bearerToken(request)) return;
    const hasSessionCookie = Boolean(request.cookies[SESSION_COOKIE]);
    if (!hasSessionCookie && !request.url.startsWith('/api/auth/')) return;
    const header = request.headers[CSRF_HEADER];
    if (typeof header === 'string' && header.toLowerCase() === CSRF_HEADER_VALUE) return;
    const origin = request.headers.origin;
    if (typeof origin === 'string' && origin === publicOrigin) return;
    return reply.code(403).send({
      statusCode: 403,
      error: 'Forbidden',
      message: 'missing X-Requested-With: schaffe header or same-origin Origin (CSRF protection)',
    });
  });
});
