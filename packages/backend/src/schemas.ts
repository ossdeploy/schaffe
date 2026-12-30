/** Zod schemas of the BFF's own endpoints — they drive validation and the OpenAPI document (/api/docs). */
import { z } from 'zod';
import { grantableRoleSchema, roleGrantSchema, schaffeRoleSchema, userRoleSchema } from '@schaffe/shared';

export const errorSchema = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
  })
  .meta({ example: { statusCode: 401, error: 'Unauthorized', message: 'authentication required' } });

const err = (statusCode: number, error: string, message: string) =>
  errorSchema.meta({ example: { statusCode, error, message } });

export const errors = {
  400: err(400, 'Bad Request', 'body/email Invalid email address'),
  401: err(401, 'Unauthorized', 'authentication required'),
  403: err(403, 'Forbidden', 'missing X-Requested-With: schaffe header (CSRF protection)'),
  404: err(404, 'Not Found', 'mock login is disabled (AUTH_MODE=oidc)'),
  500: err(500, 'Internal Server Error', 'Internal Server Error'),
  502: err(502, 'Bad Gateway', 'PostgREST is not reachable'),
  503: err(503, 'Service Unavailable', 'identity provider discovery failed'),
};

export const mockUserPublicSchema = z.object({
  email: z.string(),
  name: z.string(),
  role: userRoleSchema,
  jobTitle: z.string(),
  description: z.string(),
});

export const authConfigSchema = z
  .object({
    mode: z.enum(['oidc', 'mock']),
    displayName: z.string().describe('Label for the login button ("Sign in with {displayName}")'),
    loginUrl: z.string().describe('Start the login (oidc mode); append ?returnTo=/path'),
    mockUsers: z.array(mockUserPublicSchema).optional().describe('Only in mock mode'),
  })
  .meta({
    example: {
      mode: 'mock',
      displayName: 'Demo users',
      loginUrl: '/api/auth/login',
      mockUsers: [
        {
          email: 'employee@blackforest-sensors.example',
          name: 'Mia Schulz',
          role: 'schaffe_employee',
          jobTitle: 'Senior Frontend Engineer',
          description: 'Individual contributor, member of the Frontend Guild and Project Aurora',
        },
      ],
    },
  });

export const meSchema = z
  .object({
    sub: z.string().describe('IdP subject (oidc), `mock:<email>` (mock login) or the JWT sub (bearer)'),
    personId: z.uuid().nullable().describe('schaffe.people.id matched by lower(email); null if there is no person row'),
    email: z.string().nullable(),
    name: z.string().nullable(),
    role: schaffeRoleSchema.describe('Effective role; `schaffe_admin` = admin without data access'),
    isAdmin: z.boolean().describe('May manage role grants (/api/admin/role-grants)'),
    groups: z.array(z.string()),
    authMethod: z.enum(['session', 'access_token', 'oidc_bearer', 'postgrest_bearer']),
    expiresAt: z.string().nullable().describe('Session expiry (sliding), null for bearer tokens'),
    impersonator: z.object({ name: z.string().nullable(), endsAt: z.string() }).nullable().describe('HR user who looks at Schaffe as this person (POST /api/impersonation)'),
  })
  .meta({
    example: {
      sub: 'mock:employee@blackforest-sensors.example',
      personId: '6f1c2a8e-3b7d-4c55-9a51-0d2e8f4b7c10',
      email: 'employee@blackforest-sensors.example',
      name: 'Mia Schulz',
      role: 'schaffe_employee',
      isAdmin: false,
      groups: [],
      authMethod: 'session',
      expiresAt: '2026-11-28T18:00:00.000Z',
      impersonator: null,
    },
  });

export const mockLoginBodySchema = z
  .object({
    email: z.email().describe('One of the MOCK_USERS e-mails (see GET /api/auth/config)'),
    returnTo: z.string().optional().describe('Relative path to continue at; sanitized, default /'),
  })
  .meta({ example: { email: 'hr.admin@blackforest-sensors.example' } });

export const mockLoginResponseSchema = z
  .object({ me: meSchema, returnTo: z.string() })
  .meta({
    example: {
      me: {
        sub: 'mock:hr.admin@blackforest-sensors.example',
        personId: '0b7d6c1e-2f4a-4d3b-8e9f-5a6b7c8d9e0f',
        email: 'hr.admin@blackforest-sensors.example',
        name: 'Lena Hoffmann',
        role: 'schaffe_hr',
        isAdmin: false,
        groups: [],
        authMethod: 'session',
        expiresAt: '2026-11-28T18:00:00.000Z',
        impersonator: null,
      },
      returnTo: '/',
    },
  });

export const loginQuerySchema = z.object({
  returnTo: z.string().optional().describe('Relative path (e.g. /people/123) — absolute or protocol-relative URLs are ignored'),
});

export const callbackQuerySchema = z
  .object({
    code: z.string().optional(),
    state: z.string().optional(),
    iss: z.string().optional(),
    session_state: z.string().optional(),
    error: z.string().optional(),
    error_description: z.string().optional(),
  })
  .loose();

export const logoutResponseSchema = z
  .object({
    redirectUrl: z.string().describe('Navigate here: the IdP end_session_endpoint (oidc) or /login (mock)'),
  })
  .meta({
    example: {
      redirectUrl:
        'https://auth.example.com/realms/acme/protocol/openid-connect/logout?post_logout_redirect_uri=https%3A%2F%2Fschaffe.example.com%2Flogin&client_id=schaffe&id_token_hint=eyJ…',
    },
  });

const checkSchema = z.object({
  ok: z.boolean(),
  latencyMs: z.number(),
  error: z.string().optional(),
});

export const healthSchema = z
  .object({
    status: z.enum(['ok', 'degraded']),
    authMode: z.enum(['oidc', 'mock']),
    mcp: z.boolean().describe('MCP endpoint mounted'),
    checks: z.object({ database: checkSchema, postgrest: checkSchema }),
  })
  .meta({
    example: {
      status: 'ok',
      authMode: 'mock',
      mcp: true,
      checks: { database: { ok: true, latencyMs: 2 }, postgrest: { ok: true, latencyMs: 5 } },
    },
  });

export const redirectSchema = z.null().describe('Redirect (see Location header)');

const grantExample = { email: 'hr.admin@blackforest-sensors.example', role: 'schaffe_hr', grantedBy: 'owner@blackforest-sensors.example', updatedAt: '2026-11-28T10:00:00.000Z' };

export const roleGrantsSchema = z.array(roleGrantSchema).meta({ example: [grantExample] });

export const roleGrantParamsSchema = z.object({
  email: z.email().toLowerCase().describe('E-mail address the user signs in with').meta({ example: grantExample.email }),
});

export const roleGrantBodySchema = z.object({ role: grantableRoleSchema }).meta({ example: { role: 'schaffe_hr' } });

export const trainingParamsSchema = z.object({ id: z.uuid().describe('trainings.id').meta({ example: '6f1c2a8e-3b7d-4c55-9a51-0d2e8f4b7c10' }) });

export const trainingLaunchSchema = z
  .object({ url: z.string().describe('Address of the course on SCORM_BASE_URL, for an iframe') })
  .meta({ example: { url: 'https://schaffe-courses.example.com/scorm/6f1c2a8e-3b7d-4c55-9a51-0d2e8f4b7c10.1798800000.Zm9v/player' } });
