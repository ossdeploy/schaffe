/**
 * stdio entry: `pnpm mcp:stdio` (root) → POSTGREST_URL + PGRST_JWT_SECRET from ../credentials/packages/mcp/.env.local.
 * Mints a `schaffe_service` JWT (sub `service:mcp-stdio`) and re-mints it before it expires.
 * stdout is the MCP channel — log to stderr only.
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { serviceTokenProvider } from './jwt.js';
import { createSchaffeMcpServer } from './server.js';

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`[schaffe-mcp] ${name} is not set (run via \`pnpm mcp:stdio\` so ../credentials/packages/mcp/.env.local is loaded)`);
    process.exit(1);
  }
  return value;
}

const postgrestUrl = requireEnv('POSTGREST_URL');
const secret = requireEnv('PGRST_JWT_SECRET');
if (secret.length < 32) {
  console.error('[schaffe-mcp] PGRST_JWT_SECRET must be at least 32 characters');
  process.exit(1);
}

const server = createSchaffeMcpServer({ postgrestUrl, token: serviceTokenProvider(secret, { sub: 'service:mcp-stdio' }) });
await server.connect(new StdioServerTransport());
console.error(`[schaffe-mcp] stdio server ready (PostgREST ${postgrestUrl})`);

const shutdown = () => {
  void server.close().finally(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.stdin.on('end', shutdown);
