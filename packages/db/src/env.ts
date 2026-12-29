/** Env of @schaffe/db — loaded from ../credentials/.env.local by the root scripts (with-env helper). */
export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    throw new Error(`${name} is not set. Run through the root scripts (e.g. \`pnpm local:postgres:migrate\`), which load ../credentials/.env.local.`);
  }
  return value;
}

export const databaseUrl = (): string => requireEnv('DATABASE_URL');
export const postgrestUrl = (): string => process.env.POSTGREST_URL || 'http://localhost:6742';
export const jwtSecret = (): string => requireEnv('PGRST_JWT_SECRET');
export const authenticatorPassword = (): string => requireEnv('SCHAFFE_AUTHENTICATOR_PASSWORD');

export const POSTGREST_CONTAINER = `${process.env.SCHAFFE_STACK || 'schaffe-localhost'}-postgrest`;
