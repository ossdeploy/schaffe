import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import { jsonSchemaTransform } from 'fastify-type-provider-zod';
import type { Env } from '../env.js';

export const DOCS_PREFIX = '/api/docs';

/** OpenAPI 3.0 document derived from the zod route schemas; Swagger UI at /api/docs, JSON at /api/docs/json. The UI also shows the data API, as the signed-in person may use it. */
export const openApiPlugin = fp<{ env: Env }>(async (app: FastifyInstance, { env }) => {
  await app.register(swagger, {
    openapi: {
      openapi: '3.0.3',
      info: {
        title: 'Schaffe API',
        version: '0.14.0',
        description:
          'Backend-for-frontend of Schaffe (API-first HR tool). Auth endpoints, the current user, and a PostgREST proxy at ' +
          '`/api/rest/*` (all directory data: people, org_units, memberships, reporting_lines, change_log, rpc/search, …). ' +
          'Browsers authenticate with the `schaffe_session` cookie (state-changing requests need `X-Requested-With: schaffe`); ' +
          'API clients send `Authorization: Bearer <token>` with an access token from the page [Access tokens](/access-tokens) ' +
          '(also accepted: an OIDC access token, or a PostgREST JWT when AUTH_MODE=mock). ' +
          'Every table and function of the data API is described in the second definition of this page, ' +
          '[Data](/api/docs?urls.primaryName=Data) (sign in to Schaffe first), as JSON at `GET /api/rest/`.',
      },
      servers: [{ url: env.PUBLIC_BASE_URL, description: 'Schaffe' }],
      tags: [
        { name: 'auth', description: 'Login (OIDC / mock), logout, current user' },
        { name: 'tokens', description: 'Access tokens for the API, the command line and AI assistants' },
        { name: 'oauth', description: 'Sign-in of the command line and of AI assistants' },
        { name: 'admin', description: 'Role grants (admins only)' },
        { name: 'rest', description: 'PostgREST proxy (schema api)' },
        { name: 'careers', description: 'Open positions for outsiders, without signing in' },
        { name: 'trainings', description: 'SCORM courses: upload and start' },
        { name: 'mcp', description: 'Model Context Protocol (streamable HTTP)' },
        { name: 'system', description: 'Health' },
      ],
      components: {
        securitySchemes: {
          cookieAuth: { type: 'apiKey', in: 'cookie', name: 'schaffe_session' },
          bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        },
      },
    },
    transform: jsonSchemaTransform,
  });

  await app.register(swaggerUi, {
    routePrefix: DOCS_PREFIX,
    staticCSP: true,
    uiConfig: {
      docExpansion: 'list',
      deepLinking: true,
      persistAuthorization: false,
      urls: [
        { url: `${DOCS_PREFIX}/json`, name: 'App' },
        { url: '/api/rest/', name: 'Data' },
      ],
    },
    theme: { title: 'Schaffe API' },
  });
});
