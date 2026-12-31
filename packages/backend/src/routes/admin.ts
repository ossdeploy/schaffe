import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { actorSub } from '../lib/auth.js';
import { errors, roleGrantBodySchema, roleGrantParamsSchema, roleGrantsSchema } from '../schemas.js';
import { requirePrincipal } from './rest-proxy.js';

const URL = '/api/admin/role-grants';

/** Admins give roles to e-mail addresses, their own included. Every change lands in the change log. */
export const adminRoutes: FastifyPluginAsyncZod<{ ctx: AppContext }> = async (app, { ctx }) => {
  const { sessions } = ctx.auth;
  const security: { [name: string]: string[] }[] = [{ cookieAuth: [] }, { bearerAuth: [] }];
  const common = { tags: ['admin'], security };
  const failures = { 400: errors[400], 401: errors[401], 403: errors[403], 500: errors[500] };

  /** The calling admin, or null after a 401/403 was sent. */
  async function requireAdmin(request: FastifyRequest, reply: FastifyReply) {
    const principal = await requirePrincipal(ctx, request, reply);
    if (!principal) return null;
    if (!principal.isAdmin || !principal.email) {
      const message = principal.isAdmin ? 'your account has no verified e-mail address' : 'admins only';
      reply.code(403).send({ statusCode: 403, error: 'Forbidden', message });
      return null;
    }
    return { sub: actorSub(principal), email: principal.email };
  }

  app.get(URL, { schema: { ...common, summary: 'List role grants', response: { 200: roleGrantsSchema, ...failures } } }, async (request, reply) => {
    if (!(await requireAdmin(request, reply))) return reply;
    return sessions.listGrants();
  });

  app.put(
    `${URL}/:email`,
    {
      schema: {
        ...common,
        summary: 'Grant a role',
        description: 'Creates or replaces the grant of this e-mail address; effective with the next request. A grant to oneself ends with the admin right. Admins are HR without a grant; `schaffe_employee` takes that from them.',
        params: roleGrantParamsSchema,
        body: roleGrantBodySchema,
        response: { 204: z.null().describe('Granted'), ...failures },
      },
    },
    async (request, reply) => {
      const actor = await requireAdmin(request, reply);
      if (!actor) return reply;
      await sessions.setGrant(request.params.email, request.body.role, actor);
      ctx.auth.clearCaches();
      return reply.code(204).send(null);
    },
  );

  app.delete(
    `${URL}/:email`,
    {
      schema: {
        ...common,
        summary: 'Revoke a grant',
        description: 'The user falls back to the role of their groups with the next request.',
        params: roleGrantParamsSchema,
        response: { 204: z.null().describe('Revoked'), 404: errors[404], ...failures },
      },
    },
    async (request, reply) => {
      const actor = await requireAdmin(request, reply);
      if (!actor) return reply;
      const removed = await sessions.setGrant(request.params.email, null, actor);
      if (!removed) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: 'no grant for this e-mail address' });
      ctx.auth.clearCaches();
      return reply.code(204).send(null);
    },
  );
};
