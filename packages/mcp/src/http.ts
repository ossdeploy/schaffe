import type { IncomingMessage, ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createSchaffeMcpServer } from './server.js';

export interface McpHttpHandlerOptions {
  /** PostgREST base URL, e.g. `http://localhost:6742` */
  postgrestUrl: string;
  /**
   * Answer POSTs with a single JSON response instead of an SSE stream (default `true`; simpler behind proxies).
   * The tools never stream progress, so nothing is lost.
   */
  enableJsonResponse?: boolean;
  /** override fetch used for PostgREST (tests) */
  fetch?: typeof fetch;
}

/**
 * Handles one MCP streamable-HTTP request (stateless: a fresh server + transport per request, no session id).
 * - `parsedBody`: the already parsed JSON body (Fastify `request.body`), or `undefined` to let the transport read the stream.
 * - `token`: the PostgREST JWT for the calling user — all tool calls run with exactly that role.
 * Only POST is supported; GET/DELETE get 405 (allowed by the spec for servers without SSE streams / sessions).
 */
export type McpHttpHandler = (req: IncomingMessage, res: ServerResponse, parsedBody: unknown, token: string) => Promise<void>;

function rpcError(res: ServerResponse, status: number, message: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }));
}

export function createMcpHttpHandler(opts: McpHttpHandlerOptions): McpHttpHandler {
  const enableJsonResponse = opts.enableJsonResponse ?? true;
  return async (req, res, parsedBody, token) => {
    if (req.method !== 'POST') {
      rpcError(res, 405, 'Method not allowed (stateless MCP endpoint: POST only).', { Allow: 'POST' });
      return;
    }
    const server = createSchaffeMcpServer({ postgrestUrl: opts.postgrestUrl, token: () => token, fetch: opts.fetch });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, parsedBody);
    } catch (err) {
      if (!res.headersSent) rpcError(res, 500, `Internal server error: ${err instanceof Error ? err.message : String(err)}`);
      else res.end();
    }
  };
}
