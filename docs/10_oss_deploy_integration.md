# OSS Deploy integration (deployment sketch)

Status: **docs only** — no deployable exists yet in the ossdeploy_com repo. This page describes what a
`deployables/kollege/<version>/template/iac` would contain so that Kollege works exactly like other
OSS Deploy deployables (reference: Haben, `deployables/haben/2/template/iac`).

## 1. Topology

```mermaid
flowchart LR
  browser[Browser / SPA] -->|https://kollege.example.com| ingress
  apiclient[API / MCP client] -->|Bearer access token| ingress
  ingress -->|/api/*, /mcp| backend["@kollege/backend :6743"]
  ingress -->|/*| frontend[static SPA]
  backend -->|knex, owner role| pg[(Postgres)]
  backend -->|HS256 JWT per user| postgrest[PostgREST :3000]
  postgrest --> pg
  backend -->|discovery, token, userinfo, JWKS| keycloak[Keycloak realm of the tenant]
  browser -->|authorize / logout| keycloak
```

One public origin (`PUBLIC_BASE_URL`, e.g. `https://kollege.example.com`) serves the SPA and the backend, so the
session cookie is first-party, `SameSite=Lax` works and no CORS is needed. PostgREST is cluster-internal only.

## 2. Keycloak client (identical to Haben's)

Confidential client, standard (authorization code) flow, PKCE S256 enforced, groups claim via the group membership
mapper. Terraform sketch (`terraform/keycloak/resource_keycloak_openid_client.tf`):

```hcl
resource "keycloak_openid_client" "kollege" {
  realm_id  = keycloak_realm.tenant.id
  client_id = var.openid_client_id          # e.g. "kollege"
  name      = "Kollege"
  enabled   = true

  access_type           = "CONFIDENTIAL"
  standard_flow_enabled = true
  # Kollege always sends a PKCE S256 challenge.
  pkce_code_challenge_method = "S256"

  client_secret = random_password.openid_client_secret.result

  valid_redirect_uris = [
    "${var.kollege_base_url}${var.kollege_openid_callback_path}",   # default path: /api/auth/callback
  ]
  valid_post_logout_redirect_uris = [
    "${var.kollege_base_url}/*",                                      # Kollege uses ${base}/login
  ]
  web_origins = [
    var.kollege_base_url,
  ]
}

# Kollege reads the role from this claim (id_token, UserInfo and access token — the latter for Bearer API clients).
resource "keycloak_openid_group_membership_protocol_mapper" "kollege_groups" {
  realm_id  = keycloak_realm.tenant.id
  client_id = keycloak_openid_client.kollege.id
  name       = "groups"
  claim_name = "groups"
  full_path  = false            # "/kollege-hr" (full_path = true) is accepted as well

  add_to_access_token = true
  add_to_id_token     = true
  add_to_userinfo     = true
}

resource "keycloak_group" "kollege_hr" {
  realm_id = keycloak_realm.tenant.id
  name     = "kollege-hr"
}

variable "kollege_openid_callback_path" {
  type    = string
  default = "/api/auth/callback"
}
```

Outputs as in Haben: `openid_issuer = "${var.keycloak_url}/realms/${keycloak_realm.tenant.realm}"`,
`openid_client_id`, `openid_client_secret` (sensitive) → Kubernetes secret `kollege-oidc`
(`oidc-issuer`, `oidc-client-id`, `oidc-client-secret`).

Optional for API/MCP clients that need Bearer tokens whose `aud` is Kollege: add an audience mapper
(`keycloak_openid_audience_protocol_mapper`, `included_client_audience = "kollege"`). Without it Keycloak access
tokens carry `aud: account` and `azp: <client>`; Kollege accepts a token when `aud` **or** `azp` matches
`OIDC_ACCESS_TOKEN_AUDIENCE` (default: `OIDC_CLIENT_ID`), so tokens issued to the Kollege client itself work as-is.
Tokens of *other* clients (e.g. a CLI client) need their client id listed in `OIDC_ACCESS_TOKEN_AUDIENCE`.

## 3. Groups → roles

| Keycloak group (claim `OIDC_GROUPS_CLAIM`, default `groups`) | Kollege role (PostgREST JWT `role`) |
|---|---|
| `OIDC_GROUP_HR` (default `kollege-hr`), with or without leading `/` | `kollege_hr` — read + write |
| anything else / no groups | `kollege_employee` — read all directory data |

The role is fixed at login and stored in the session (`app_private.sessions.role`); group changes take effect at the
next login. Users are mapped to people by `lower(email) = people.email`; a user without a person row can still log
in (`personId: null`, JWT `sub = "oidc:<keycloak sub>"`). Unlike Haben, nobody is rejected for missing groups.

## 4. Backend environment (helm sketch)

```yaml
# helm/kollege/templates/kollege.yaml (backend container excerpt)
env:
  - name: NODE_ENV
    value: production            # JSON logs instead of pino-pretty
  - name: HOST
    value: "0.0.0.0"
  - name: PORT
    value: "6743"
  - name: PUBLIC_BASE_URL
    value: "https://{{ .Values.host }}"
  - name: DATABASE_URL           # owner role (sessions table + person lookup); migrations run as a job
    valueFrom: { secretKeyRef: { name: kollege-db, key: owner-url } }
  - name: POSTGREST_URL
    value: "http://kollege-postgrest:3000"
  - name: PGRST_JWT_SECRET       # same secret as PostgREST's PGRST_JWT_SECRET (>= 32 chars)
    valueFrom: { secretKeyRef: { name: kollege-jwt, key: secret } }
  - name: SESSION_SECRET         # cookie signing, >= 32 chars
    valueFrom: { secretKeyRef: { name: kollege-session, key: secret } }
  - name: AUTH_MODE
    value: oidc
  - name: OIDC_ISSUER
    valueFrom: { secretKeyRef: { name: kollege-oidc, key: oidc-issuer } }
  - name: OIDC_CLIENT_ID
    valueFrom: { secretKeyRef: { name: kollege-oidc, key: oidc-client-id } }
  - name: OIDC_CLIENT_SECRET
    valueFrom: { secretKeyRef: { name: kollege-oidc, key: oidc-client-secret } }
  - name: OIDC_SCOPES
    value: "openid profile email"
  - name: OIDC_DISPLAY_NAME
    value: "OSS Deploy"
  - name: OIDC_GROUPS_CLAIM
    value: groups
  - name: OIDC_GROUP_HR
    value: kollege-hr
  - name: OIDC_CALLBACK_PATH
    value: /api/auth/callback
readinessProbe:
  httpGet: { path: /api/health, port: 6743 }   # 503 while DB or PostgREST is down
```

All variables, defaults and validation: `packages/backend/src/env.ts` / `packages/backend/.env.example`.
The backend refuses to start with a list of the offending keys (never their values) when something is missing.
`OIDC_ISSUER` must be https (http is accepted for localhost only).

## 5. Flow details (what Keycloak sees)

| Step | Request |
|---|---|
| Login | `GET /api/auth/login?returnTo=/people` → 302 `authorization_endpoint?response_type=code&client_id=…&redirect_uri=${PUBLIC_BASE_URL}/api/auth/callback&scope=openid profile email&state=…&nonce=…&code_challenge=…&code_challenge_method=S256`. State, nonce, PKCE verifier and `returnTo` live in the signed httpOnly cookie `kollege_oidc` (Path = callback path, 10 min). |
| Callback | `GET /api/auth/callback?code=…&state=…&iss=…` → token request (client_secret_post + `code_verifier`), id_token validation (iss, aud, nonce, signature), UserInfo → session row + `kollege_session` cookie (httpOnly, SameSite=Lax, Secure on https) → 302 `returnTo`. Failures → 302 `/login?error=…`. |
| Logout | `POST /api/auth/logout` → `{ redirectUrl: end_session_endpoint?post_logout_redirect_uri=${PUBLIC_BASE_URL}/login&client_id=…&id_token_hint=… }` |
| API / MCP clients | `Authorization: Bearer <Keycloak access token>` on `/api/rest/*`, `/api/me`, `/mcp` — verified against the realm JWKS (`iss`, `exp`, signature, `aud`/`azp`). |

Reverse proxy requirements: forward `Host`/`X-Forwarded-*` (Fastify runs with `trustProxy`), do not strip the
`Cookie` header, allow streaming responses on `/mcp` and `/api/rest`.

## 6. Checklist for a real deployable

- [ ] Keycloak client + groups mapper + `kollege-hr` group (above); assign HR staff to the group
- [ ] Secrets: `kollege-oidc`, `kollege-jwt` (shared with PostgREST), `kollege-session`, `kollege-db`
- [ ] Postgres + PostgREST (`PGRST_DB_SCHEMAS=api`, `PGRST_DB_ANON_ROLE=kollege_anon`, same `PGRST_JWT_SECRET`)
- [ ] Migration job (`@kollege/db migrate`) before the backend rollout
- [ ] Ingress: `/api`, `/mcp` → backend; everything else → SPA (fallback to `index.html`)
- [ ] `AUTH_MODE=oidc` (never `mock` in production — mock login lets anyone pick a demo identity)
