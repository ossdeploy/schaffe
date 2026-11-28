import type { Knex } from 'knex';
import type { Env } from './env.js';
import type { Authenticator } from './lib/auth.js';
import type { OidcService } from './lib/oidc.js';

/** Long-lived services shared by all route plugins. */
export interface AppContext {
  env: Env;
  db: Knex;
  auth: Authenticator;
  oidc: OidcService | null;
  /** true when /mcp is mounted (the @kollege/mcp/http import succeeded) */
  mcpMounted: boolean;
}
