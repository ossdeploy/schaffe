import path from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';

/** antd injects <style> elements at runtime, hence 'unsafe-inline' for styles only. */
const csp = (courses: string | undefined) =>
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; " +
  "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" + (courses ? `; frame-src ${courses}` : '');

/** A browser navigation to a client-side route (gets index.html); API paths and missing assets stay 404. */
export const isPageRequest = (request: FastifyRequest): boolean =>
  request.method === 'GET' &&
  !/^\/(?:api|mcp)(?:[/?]|$)/.test(request.url) &&
  String(request.headers.accept ?? '').includes('text/html');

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
