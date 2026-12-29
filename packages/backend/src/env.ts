/**
 * Environment of @schaffe/backend — validated with zod at startup (fail fast with a readable message).
 * Real values: ../credentials/packages/backend/.env.local (loaded by the `with-env` wrapper in the package scripts).
 */
import { z } from 'zod';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** Empty strings in .env files mean "not set". */
const optionalString = z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.string().optional());
const withDefault = (fallback: string) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.string().default(fallback));
const intWithDefault = (fallback: number, min = 1) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.coerce.number().int().min(min).default(fallback),
  );
const httpUrl = z.url({ protocol: /^https?$/ }).transform((v) => v.replace(/\/+$/, ''));

export const envSchema = z
  .object({
    NODE_ENV: withDefault('development'),
    LOG_LEVEL: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    ),
    HOST: withDefault('127.0.0.1'),
    PORT: intWithDefault(6743),
    /** Built SPA to serve next to the API (container image). Unset: API only, e.g. behind the Vite dev server. */
    FRONTEND_DIR: optionalString,

    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    POSTGREST_URL: httpUrl,
    PGRST_JWT_SECRET: z.string().min(32, 'must be at least 32 characters (HS256 secret shared with PostgREST)'),
    SESSION_SECRET: z.string().min(32, 'must be at least 32 characters'),
    PUBLIC_BASE_URL: httpUrl,
    /**
     * Host name for SCORM courses, served by this process too: they are foreign code and must not run on the origin of the app.
     * Unset: no courses, except on a developer machine (http://scorm.localhost).
     */
    SCORM_BASE_URL: optionalString.pipe(httpUrl.optional()),

    AUTH_MODE: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.enum(['oidc', 'mock']).default('oidc'),
    ),
    OIDC_ISSUER: optionalString.pipe(httpUrl.optional()),
    OIDC_CLIENT_ID: optionalString,
    /** Unset: a public client, which signs in with PKCE alone (local development). */
    OIDC_CLIENT_SECRET: optionalString,
    OIDC_SCOPES: withDefault('openid profile email'),
    OIDC_DISPLAY_NAME: withDefault('OSS Deploy'),
    OIDC_GROUPS_CLAIM: withDefault('groups'),
    OIDC_GROUP_HR: withDefault('schaffe-hr'),
    /** Admins: manage role grants, no data access by default. Comma separated. */
    OIDC_GROUPS_ADMIN: withDefault('tenant_owner,tenant_contributor'),
    /** An admin who is also in this group is a normal user (schaffe_employee) as well. */
    OIDC_GROUP_MEMBER: withDefault('tenant_member'),
    /** Who may sign in besides admins and HR. Comma separated, empty = everyone the IdP lets in. */
    OIDC_GROUPS_ALLOWED: optionalString,
    OIDC_CALLBACK_PATH: withDefault('/api/auth/callback').pipe(z.string().regex(/^\/[^/\\]/, 'must be an absolute path like /api/auth/callback')),
    /** Accepted `aud`/`azp` of OIDC access tokens presented as Bearer (default: OIDC_CLIENT_ID). Comma separated. */
    OIDC_ACCESS_TOKEN_AUDIENCE: optionalString,

    SESSION_COOKIE_NAME: withDefault('schaffe_session').pipe(z.string().regex(/^[\w-]+$/)),
    /** Sliding idle timeout of a session. */
    SESSION_IDLE_TTL_MINUTES: intWithDefault(8 * 60),
    /** Absolute lifetime of a session, regardless of activity. */
    SESSION_MAX_AGE_HOURS: intWithDefault(7 * 24),
    /** Lifetime of the per-session PostgREST JWT the proxy mints. */
    POSTGREST_JWT_TTL_SECONDS: intWithDefault(300, 30),
  })
  .superRefine((env, ctx) => {
    if (env.SCORM_BASE_URL && new URL(env.SCORM_BASE_URL).hostname === new URL(env.PUBLIC_BASE_URL).hostname) {
      ctx.addIssue({ code: 'custom', path: ['SCORM_BASE_URL'], message: 'must have another host name than PUBLIC_BASE_URL' });
    }
    if (env.AUTH_MODE !== 'oidc') return;
    for (const key of ['OIDC_ISSUER', 'OIDC_CLIENT_ID'] as const) {
      if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'is required when AUTH_MODE=oidc' });
    }
    if (env.OIDC_ISSUER) {
      const url = new URL(env.OIDC_ISSUER);
      if (url.protocol !== 'https:' && !LOCAL_HOSTS.has(url.hostname)) {
        ctx.addIssue({ code: 'custom', path: ['OIDC_ISSUER'], message: 'must use https (http is only allowed for localhost)' });
      }
    }
    if (!env.OIDC_SCOPES.split(/\s+/).includes('openid')) {
      ctx.addIssue({ code: 'custom', path: ['OIDC_SCOPES'], message: 'must contain "openid"' });
    }
  })
  .transform((env) => ({ ...env, SCORM_BASE_URL: env.SCORM_BASE_URL ?? (isLocalHttpUrl(env.PUBLIC_BASE_URL) ? `http://scorm.localhost:${env.PORT}` : undefined) }));

export type Env = z.infer<typeof envSchema>;

export class EnvError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid backend environment:\n${issues.map((i) => `  - ${i}`).join('\n')}\n` +
      'Values come from ../credentials/packages/backend/.env.local (see packages/backend/.env.example, `pnpm local:credentials:init`).');
    this.name = 'EnvError';
  }
}

/** Parses + validates the environment. Never includes values in error messages (they may be secrets). */
export function loadEnv(source: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new EnvError(
      result.error.issues.map((issue) => {
        const message = /received undefined/.test(issue.message) ? 'is required' : issue.message;
        return `${issue.path.join('.') || '(root)'}: ${message}`;
      }),
    );
  }
  return result.data;
}

export const isHttps = (env: Pick<Env, 'PUBLIC_BASE_URL'>): boolean => env.PUBLIC_BASE_URL.startsWith('https://');
export const isLocalHttpUrl = (value: string): boolean => {
  const url = new URL(value);
  return url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname);
};
