/**
 * ALL /mcp → MCP streamable HTTP handler from @kollege/mcp (`createMcpHttpHandler` from "@kollege/mcp/http").
 * The module is imported dynamically: if packages/mcp is not built (yet), the backend still starts and logs why
 * /mcp is not mounted. Auth is identical to /api/rest (bearer or session); the handler receives the minted
 * PostgREST JWT and talks to PostgREST itself.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FastifyBaseLogger, FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { errors } from '../schemas.js';
import { requirePrincipal } from './rest-proxy.js';

export type McpHttpHandler = (req: IncomingMessage, res: ServerResponse, parsedBody: unknown, token: string) => Promise<void>;
type McpModule = { createMcpHttpHandler: (opts: { postgrestUrl: string; enableJsonResponse?: boolean }) => McpHttpHandler };

const MCP_MODULE = '@kollege/mcp/http';

/** Loads the MCP handler factory; returns null (with a log line) when @kollege/mcp is not available. */
export async function loadMcpHandler(ctx: Pick<AppContext, 'env'>, log: FastifyBaseLogger): Promise<McpHttpHandler | null> {
  try {
    // variable specifier: no compile-time dependency on the (possibly unbuilt) package types
    const specifier: string = MCP_MODULE;
    const mod = (await import(specifier)) as Partial<McpModule>;
    if (typeof mod.createMcpHttpHandler !== 'function') {
      log.warn(`MCP not mounted: ${MCP_MODULE} has no createMcpHttpHandler export`);
      return null;
    }
    const handler = mod.createMcpHttpHandler({ postgrestUrl: ctx.env.POSTGREST_URL });
    log.info(`MCP mounted at /mcp (${MCP_MODULE})`);
    return handler;
  } catch (err) {
    log.warn(
      `MCP not mounted: could not import ${MCP_MODULE} (${err instanceof Error ? err.message.split('\n')[0] : String(err)}). ` +
        'Build it with `pnpm --filter @kollege/mcp build` and restart the backend.',
    );
    return null;
  }
}

export const mcpRoutes: FastifyPluginAsync<{ ctx: AppContext; handler: McpHttpHandler }> = async (app, { ctx, handler }) => {
  const description =
    'Model Context Protocol (streamable HTTP transport, JSON-RPC 2.0, stateless) with the read-only Kollege tools (search, ' +
    'list_people, get_person, list_org_units, get_org_unit, get_org_unit_tree, get_management_chain, list_changes, ' +
    'headcount_timeline). POST carries JSON-RPC messages (send `Accept: application/json, text/event-stream`); GET/DELETE are ' +
    'answered with 405 by the stateless transport. Auth like /api/rest: `Authorization: Bearer` (OIDC access token in oidc ' +
    'mode, PostgREST JWT in mock mode) or the session cookie (+ `X-Requested-With: kollege`). Tools run with the caller\'s role.';
  const responses = {
    200: z.unknown().describe('JSON-RPC response (application/json) or SSE stream (text/event-stream)'),
    202: z.null().describe('Accepted (notifications)'),
    400: z.unknown().describe('Invalid JSON-RPC / MCP request'),
    401: errors[401],
    403: errors[403],
    405: z.unknown().describe('Method not allowed (GET/DELETE on the stateless transport)'),
    406: z.unknown().describe('Accept header must include application/json and text/event-stream'),
    500: z.unknown().describe('JSON-RPC internal error'),
  };
  const security: { [name: string]: string[] }[] = [{ bearerAuth: [] }, { cookieAuth: [] }];
  const routeHandler = async (request: FastifyRequest, reply: FastifyReply) => {
      const principal = await requirePrincipal(ctx, request, reply);
      if (!principal) return reply;
      const token = ctx.auth.postgrestToken(principal);
      reply.hijack();
      try {
        await handler(request.raw, reply.raw, request.body, token);
      } catch (err) {
        request.log.error({ err }, 'MCP handler failed');
        if (!reply.raw.headersSent) {
          reply.raw.writeHead(500, { 'content-type': 'application/json' });
          reply.raw.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null }));
        } else if (!reply.raw.writableEnded) {
          reply.raw.end();
        }
      }
  };
  app.route({
    method: 'POST',
    url: '/mcp',
    schema: {
      tags: ['mcp'],
      summary: 'MCP streamable HTTP endpoint',
      description,
      security,
      body: z.unknown().meta({ example: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} } }),
      response: responses,
    },
    handler: routeHandler,
  });
  app.route({
    method: ['GET', 'DELETE'],
    url: '/mcp',
    schema: { tags: ['mcp'], summary: 'MCP SSE stream / session end (405 on the stateless transport)', description, security, response: responses },
    handler: routeHandler,
  });
};
