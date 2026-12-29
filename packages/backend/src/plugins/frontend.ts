import { readFile } from 'node:fs/promises';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import type { Env } from '../env.js';

/** antd injects <style> elements at runtime, hence 'unsafe-inline' for styles only. */
const csp = (courses: string | undefined) =>
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; " +
  "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" + (courses ? `; frame-src ${courses}` : '');

/** A browser navigation to a client-side route (gets index.html); API paths and missing assets stay 404. */
export const isPageRequest = (request: FastifyRequest): boolean =>
  request.method === 'GET' &&
  !/^\/(?:api|mcp)(?:[/?]|$)/.test(request.url) &&
  String(request.headers.accept ?? '').includes('text/html');

/** index.html without the tag that keeps search engines out. */
export const sendIndexable = async (reply: FastifyReply, env: Env) =>
  reply
    .header('Content-Security-Policy', csp(env.SCORM_BASE_URL))
    .header('Cache-Control', 'no-cache')
    .type('text/html; charset=utf-8')
    .send((await readFile(path.resolve(env.FRONTEND_DIR!, 'index.html'), 'utf8')).replace(/<meta name="robots"[^>]*>/, ''));

/** Serves the built SPA from the same origin as the API (container image). */
export const frontendPlugin = fp<{ root: string; courses?: string }>(async (app: FastifyInstance, { root, courses }) => {
  await app.register(fastifyStatic, {
    root: path.resolve(root),
    wildcard: false,
    cacheControl: false,
    setHeaders: (reply, file) => {
      reply.header('Content-Security-Policy', csp(courses));
      // Vite puts a content hash into the names below assets/
      reply.header('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });
});
