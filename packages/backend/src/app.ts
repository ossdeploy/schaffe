import cookie from '@fastify/cookie';
import Fastify, { type FastifyError, type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { hasZodFastifySchemaValidationErrors, serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import type { Knex } from 'knex';
import type { AppContext } from './context.js';
import type { Env } from './env.js';
import { Authenticator } from './lib/auth.js';
import { OidcService } from './lib/oidc.js';
import { applyRetention } from './lib/retention.js';
import { TokenStore } from './lib/tokens.js';
import { syncTrainingRecords } from './lib/trainings.js';
import { createKnex, SessionStore } from './lib/sessions.js';
import { frontendPlugin, isPageRequest, sendIndexable } from './plugins/frontend.js';
import { DOCS_PREFIX, openApiPlugin } from './plugins/openapi.js';
import { securityPlugin } from './plugins/security.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { careerRoutes, careersOn } from './routes/careers.js';
import { healthRoutes } from './routes/health.js';
import { impersonationRoutes } from './routes/impersonation.js';
import { loadMcpHandler, mcpRoutes, type McpHttpHandler } from './routes/mcp.js';
import { restProxyRoutes } from './routes/rest-proxy.js';
import { tokenRoutes } from './routes/tokens.js';
import { trainingRoutes } from './routes/trainings.js';

/** Query parameters whose values never appear in logs. */
const SECRET_PARAMS = /([?&](?:code|state|session_state|id_token_hint|access_token|token|nonce)=)[^&#]*/gi;
export const redactUrl = (url: string | undefined): string | undefined => url?.replace(SECRET_PARAMS, '$1[redacted]').replace(/^(\/scorm\/)[^/?]+/, '$1[redacted]');

function loggerOptions(env: Env): FastifyServerOptions['logger'] {
  const base = {
    level: env.LOG_LEVEL,
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]', 'headers.authorization', 'headers.cookie'],
      censor: '[redacted]',
    },
    serializers: {
      req: (req: { method: string; url: string; headers: Record<string, unknown>; ip?: string }) => ({
        method: req.method,
        url: redactUrl(req.url),
        remoteAddress: req.ip,
      }),
    },
  };
  if (env.NODE_ENV === 'production' || env.LOG_LEVEL === 'silent') return base;
  return {
    ...base,
    transport: {
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname', singleLine: true },
    },
  };
}

export interface BuildAppOptions {
  /** inject a knex instance (tests); otherwise created from DATABASE_URL and destroyed on close */
  db?: Knex;
  /** override the MCP handler (tests); `null` disables /mcp; default: dynamic import of @schaffe/mcp/http */
  mcpHandler?: McpHttpHandler | null;
  /** interval of the cleanup of expired sessions and of data past its retention period, and of the update of training records (ms, 0 = only at startup) */
  sessionCleanupIntervalMs?: number;
  logger?: FastifyServerOptions['logger'];
}

export async function buildApp(env: Env, opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ?? loggerOptions(env),
    trustProxy: true,
    bodyLimit: 1024 * 1024,
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: error.message });
    }
    const status = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
    if (status >= 500) request.log.error({ err: error }, 'unhandled error');
    return reply.code(status).send({
      statusCode: status,
      error: status >= 500 ? 'Internal Server Error' : (error.code ?? 'Error'),
      message: status >= 500 ? 'Internal Server Error' : error.message,
    });
  });
  app.setNotFoundHandler(async (request, reply) => {
    if (env.FRONTEND_DIR && isPageRequest(request)) {
      // index.html tells search engines to stay out; the header cannot undo that, so the career page gets it without
      if (/^\/careers(?:[/?]|$)/.test(request.url) && (await careersOn(db).catch(() => false))) return sendIndexable(reply, env);
      return reply.sendFile('index.html');
    }
    return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `Route ${request.method} ${redactUrl(request.url)} not found` });
  });

  const db = opts.db ?? createKnex(env.DATABASE_URL);
  const sessions = new SessionStore(db, env.SESSION_IDLE_TTL_MINUTES * 60_000, env.SESSION_MAX_AGE_HOURS * 3_600_000);
  const oidc = env.AUTH_MODE === 'oidc' ? new OidcService(env) : null;
  const auth = new Authenticator(env, sessions, new TokenStore(db), oidc);
  const mcpHandler = opts.mcpHandler !== undefined ? opts.mcpHandler : await loadMcpHandler({ env }, app.log);
  const ctx: AppContext = { env, db, auth, oidc, mcpMounted: Boolean(mcpHandler) };

  await app.register(cookie, { secret: env.SESSION_SECRET, hook: 'onRequest' });
  await app.register(securityPlugin, { env, docsPrefix: DOCS_PREFIX });
  await app.register(openApiPlugin, { env });

  if (env.FRONTEND_DIR) await app.register(frontendPlugin, { root: env.FRONTEND_DIR, courses: env.SCORM_BASE_URL });
  await app.register(authRoutes, { ctx });
  await app.register(tokenRoutes, { ctx });
  await app.register(adminRoutes, { ctx });
  await app.register(impersonationRoutes, { ctx });
  await app.register(healthRoutes, { ctx });
  await app.register(careerRoutes, { ctx });
  await app.register(trainingRoutes, { ctx });
  await app.register(restProxyRoutes, { ctx });
  if (mcpHandler) await app.register(mcpRoutes, { ctx, handler: mcpHandler });

  // expired sessions, data past its retention period, training records of joiners and leavers: once at startup, then periodically
  const cleanup = async () => {
    try {
      await auth.tokens.cleanupExpired();
      const removed = await sessions.cleanupExpired();
      if (removed > 0) app.log.info({ removed }, 'expired sessions removed');
    } catch (err) {
      app.log.warn({ err: err instanceof Error ? err.message : String(err) }, 'session cleanup failed');
    }
    try {
      await applyRetention(db, app.log);
    } catch (err) {
      app.log.error({ code: (err as { code?: string }).code }, 'retention run failed');
    }
    try {
      await syncTrainingRecords(db);
    } catch (err) {
      app.log.error({ code: (err as { code?: string }).code }, 'update of training records failed');
    }
  };
  const intervalMs = opts.sessionCleanupIntervalMs ?? 15 * 60_000;
  let timer: NodeJS.Timeout | null = null;
  app.addHook('onReady', async () => {
    void cleanup();
    if (intervalMs > 0) {
      timer = setInterval(() => void cleanup(), intervalMs);
      timer.unref();
    }
  });
  app.addHook('onClose', async () => {
    if (timer) clearInterval(timer);
    auth.jwtCache.clear();
    if (!opts.db) await db.destroy();
  });

  app.decorate('schaffe', ctx);
  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    schaffe: AppContext;
  }
}
