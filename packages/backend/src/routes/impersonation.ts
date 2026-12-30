import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { actorSub } from '../lib/auth.js';
import { errors } from '../schemas.js';
import { requirePrincipal } from './rest-proxy.js';

const URL = '/api/impersonation';

/** HR looks at Schaffe as another person sees it: only reading (requirePrincipal), as an employee, for half an hour, in the change log. */
export const impersonationRoutes: FastifyPluginAsyncZod<{ ctx: AppContext }> = async (app, { ctx }) => {
  const { sessions } = ctx.auth;
  const common = { tags: ['admin'], security: [{ cookieAuth: [] }] };
  const failures = { 400: errors[400], 401: errors[401], 403: errors[403], 500: errors[500] };

  app.post(
    URL,
    {
      schema: {
        ...common,
        summary: 'View Schaffe as another person (HR)',
        description: 'Applies to this session, for 30 minutes. Everything can be read as that person, except what is private towards HR; nothing can be changed.',
        body: z.object({ personId: z.uuid() }).meta({ example: { personId: '6f1c2a8e-3b7d-4c55-9a51-0d2e8f4b7c10' } }),
        response: { 204: z.null().describe('Started'), 404: errors[404], ...failures },
      },
    },
    async (request, reply) => {
      const principal = await requirePrincipal(ctx, request, reply);
      if (!principal) return reply;
      const { personId } = request.body;
      if (!principal.session || principal.role !== 'schaffe_hr' || principal.personId === personId) {
        return reply.code(403).send({ statusCode: 403, error: 'Forbidden', message: 'only HR, signed in to the app, can view Schaffe as somebody else' });
      }
      const started = await sessions.startImpersonation(principal.session.id, personId, { sub: actorSub(principal), email: principal.email });
      if (!started) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: 'no such person, or they have left' });
      return reply.code(204).send(null);
    },
  );

  app.delete(URL, { schema: { ...common, summary: 'Stop viewing as another person', response: { 204: z.null().describe('Stopped, or nothing to stop'), ...failures } } }, async (request, reply) => {
    // not requirePrincipal: it refuses everything but reading while impersonating
    const principal = await ctx.auth.authenticate(request);
    if (principal?.session && principal.impersonator) await sessions.stopImpersonation(principal.session, principal.impersonator);
    return reply.code(204).send(null);
  });
};
