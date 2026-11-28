import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { AppContext } from '../context.js';
import { signPostgrestJwt } from '../lib/jwt.js';
import { errors, healthSchema } from '../schemas.js';

async function timed(fn: () => Promise<void>): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const start = performance.now();
  try {
    await fn();
    return { ok: true, latencyMs: Math.round(performance.now() - start) };
  } catch (err) {
    return { ok: false, latencyMs: Math.round(performance.now() - start), error: err instanceof Error ? err.message : String(err) };
  }
}

export const healthRoutes: FastifyPluginAsyncZod<{ ctx: AppContext }> = async (app, { ctx }) => {
  app.get(
    '/api/health',
    {
      schema: {
        tags: ['system'],
        summary: 'Liveness + dependencies',
        description: 'Checks the database (select 1) and PostgREST (GET / with a kollege_service JWT). 503 when one is down.',
        response: { 200: healthSchema, 503: healthSchema.describe('degraded'), 500: errors[500] },
      },
    },
    async (_request, reply) => {
      const [database, postgrest] = await Promise.all([
        timed(async () => {
          await ctx.db.raw('select 1');
        }),
        timed(async () => {
          const token = signPostgrestJwt(ctx.env.PGRST_JWT_SECRET, { role: 'kollege_service', sub: 'service:kollege-backend-health' }, 60);
          const res = await fetch(`${ctx.env.POSTGREST_URL}/`, {
            headers: { authorization: `Bearer ${token}`, accept: 'application/openapi+json' },
            signal: AbortSignal.timeout(3000),
          });
          await res.body?.cancel();
          if (!res.ok) throw new Error(`PostgREST responded ${res.status}`);
        }),
      ]);
      const ok = database.ok && postgrest.ok;
      return reply.code(ok ? 200 : 503).send({
        status: ok ? 'ok' : 'degraded',
        authMode: ctx.env.AUTH_MODE,
        mcp: ctx.mcpMounted,
        checks: { database, postgrest },
      });
    },
  );
};
