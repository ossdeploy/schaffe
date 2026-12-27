# OSS Deploy integration (deployment sketch)

Status: **docs only** — no deployable exists yet in the ossdeploy_com repo. This page describes what a
`deployables/schaffe/<version>/template/iac` would contain so that Schaffe works exactly like other
OSS Deploy deployables (reference: Haben, `deployables/haben/2/template/iac`).

## 1. Topology

```mermaid
flowchart LR
  browser[Browser / SPA] -->|https://schaffe.example.com| ingress
  apiclient[API / MCP client] -->|Bearer access token| ingress
  ingress -->|/api/*, /mcp| backend["@schaffe/backend :6743"]
  ingress -->|/*| frontend[static SPA]
  backend -->|knex, owner role| pg[(Postgres)]
  backend -->|HS256 JWT per user| postgrest[PostgREST :3000]
  postgrest --> pg
  backend -->|discovery, token, userinfo, JWKS| keycloak[Keycloak realm of the tenant]
  browser -->|authorize / logout| keycloak
```

One public origin (`PUBLIC_BASE_URL`, e.g. `https://schaffe.example.com`) serves the SPA and the backend, so the
session cookie is first-party, `SameSite=Lax` works and no CORS is needed. PostgREST is cluster-internal only.

## 2. Keycloak client (identical to Haben's)

Confidential client, standard (authorization code) flow, PKCE S256 enforced, groups claim via the group membership
mapper. Terraform sketch (`terraform/keycloak/resource_keycloak_openid_client.tf`):

```hcl
resource "keycloak_openid_client" "schaffe" {
  realm_id  = keycloak_realm.tenant.id
  client_id = var.openid_client_id          # e.g. "schaffe"
  name      = "Schaffe"
  enabled   = true

  access_type           = "CONFIDENTIAL"
  standard_flow_enabled = true
  # Schaffe always sends a PKCE S256 challenge.
  pkce_code_challenge_method = "S256"

  client_secret = random_password.openid_client_secret.result

  valid_redirect_uris = [
    "${var.schaffe_base_url}${var.schaffe_openid_callback_path}",   # default path: /api/auth/callback
  ]
  valid_post_logout_redirect_uris = [
    "${var.schaffe_base_url}/*",                                      # Schaffe uses ${base}/login
  ]
  web_origins = [
    var.schaffe_base_url,
  ]
}

# Schaffe reads the role from this claim (id_token, UserInfo and access token — the latter for Bearer API clients).
resource "keycloak_openid_group_membership_protocol_mapper" "schaffe_groups" {
  realm_id  = keycloak_realm.tenant.id
  client_id = keycloak_openid_client.schaffe.id
  name       = "groups"
  claim_name = "groups"
  full_path  = false            # "/schaffe-hr" (full_path = true) is accepted as well

  add_to_access_token = true
  add_to_id_token     = true
  add_to_userinfo     = true
}

resource "keycloak_group" "schaffe_hr" {
  realm_id = keycloak_realm.tenant.id
  name     = "schaffe-hr"
}

variable "schaffe_openid_callback_path" {
  type    = string
  default = "/api/auth/callback"
}
```

Outputs as in Haben: `openid_issuer = "${var.keycloak_url}/realms/${keycloak_realm.tenant.realm}"`,
`openid_client_id`, `openid_client_secret` (sensitive) → Kubernetes secret `schaffe-oidc`
(`oidc-issuer`, `oidc-client-id`, `oidc-client-secret`).

Optional for API/MCP clients that need Bearer tokens whose `aud` is Schaffe: add an audience mapper
(`keycloak_openid_audience_protocol_mapper`, `included_client_audience = "schaffe"`). Without it Keycloak access
tokens carry `aud: account` and `azp: <client>`; Schaffe accepts a token when `aud` **or** `azp` matches
`OIDC_ACCESS_TOKEN_AUDIENCE` (default: `OIDC_CLIENT_ID`), so tokens issued to the Schaffe client itself work as-is.
Tokens of *other* clients (e.g. a CLI client) need their client id listed in `OIDC_ACCESS_TOKEN_AUDIENCE`.

## 3. Groups → roles

| Keycloak group (claim `OIDC_GROUPS_CLAIM`, default `groups`) | Schaffe role (PostgREST JWT `role`) |
|---|---|
| `OIDC_GROUP_HR` (default `schaffe-hr`), with or without leading `/` | `schaffe_hr` — read + write |
| `OIDC_GROUPS_ADMIN` (default `tenant_owner,tenant_contributor`) | `schaffe_admin` — manages role grants, sees no data until granted a role |
| anything else / no groups (e.g. `tenant_member`) | `schaffe_employee` — read all directory data |

Groups are read at every login and stored in the session; group changes take effect at the next login. Admins grant
roles in the app, see "Roles and grants" in `00_implementation_plan.md`. Users are mapped to people by `lower(email) = people.email`; a user without a person row can still log
in (`personId: null`, JWT `sub = "oidc:<keycloak sub>"`). Nobody is rejected for missing groups unless `OIDC_GROUPS_ALLOWED` is set.

## 4. Backend environment (helm sketch)

```yaml
# helm/schaffe/templates/schaffe.yaml (backend container excerpt)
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
    valueFrom: { secretKeyRef: { name: schaffe-db, key: owner-url } }
  - name: POSTGREST_URL
    value: "http://schaffe-postgrest:3000"
  - name: PGRST_JWT_SECRET       # same secret as PostgREST's PGRST_JWT_SECRET (>= 32 chars)
    valueFrom: { secretKeyRef: { name: schaffe-jwt, key: secret } }
  - name: SESSION_SECRET         # cookie signing, >= 32 chars
    valueFrom: { secretKeyRef: { name: schaffe-session, key: secret } }
  - name: AUTH_MODE
    value: oidc
  - name: OIDC_ISSUER
    valueFrom: { secretKeyRef: { name: schaffe-oidc, key: oidc-issuer } }
  - name: OIDC_CLIENT_ID
    valueFrom: { secretKeyRef: { name: schaffe-oidc, key: oidc-client-id } }
  - name: OIDC_CLIENT_SECRET
    valueFrom: { secretKeyRef: { name: schaffe-oidc, key: oidc-client-secret } }
  - name: OIDC_SCOPES
    value: "openid profile email"
  - name: OIDC_DISPLAY_NAME
    value: "OSS Deploy"
  - name: OIDC_GROUPS_CLAIM
    value: groups
  - name: OIDC_GROUP_HR
    value: schaffe-hr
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
| Login | `GET /api/auth/login?returnTo=/people` → 302 `authorization_endpoint?response_type=code&client_id=…&redirect_uri=${PUBLIC_BASE_URL}/api/auth/callback&scope=openid profile email&state=…&nonce=…&code_challenge=…&code_challenge_method=S256`. State, nonce, PKCE verifier and `returnTo` live in the signed httpOnly cookie `schaffe_oidc` (Path = callback path, 10 min). |
| Callback | `GET /api/auth/callback?code=…&state=…&iss=…` → token request (client_secret_post + `code_verifier`), id_token validation (iss, aud, nonce, signature), UserInfo → session row + `schaffe_session` cookie (httpOnly, SameSite=Lax, Secure on https) → 302 `returnTo`. Failures → 302 `/login?error=…`. |
| Logout | `POST /api/auth/logout` → `{ redirectUrl: end_session_endpoint?post_logout_redirect_uri=${PUBLIC_BASE_URL}/login&client_id=…&id_token_hint=… }` |
| API / MCP clients | `Authorization: Bearer <Keycloak access token>` on `/api/rest/*`, `/api/me`, `/mcp` — verified against the realm JWKS (`iss`, `exp`, signature, `aud`/`azp`). |

Reverse proxy requirements: forward `Host`/`X-Forwarded-*` (Fastify runs with `trustProxy`), do not strip the
`Cookie` header, allow streaming responses on `/mcp` and `/api/rest`.

## 6. Checklist for a real deployable

- [ ] Keycloak client + groups mapper + `schaffe-hr` group (above); assign HR staff to the group
- [ ] Secrets: `schaffe-oidc`, `schaffe-jwt` (shared with PostgREST), `schaffe-session`, `schaffe-db`
- [ ] Postgres + PostgREST (`PGRST_DB_SCHEMAS=api`, `PGRST_DB_ANON_ROLE=schaffe_anon`, same `PGRST_JWT_SECRET`)
- [ ] Migration job (`@schaffe/db migrate`) before the backend rollout
- [ ] Ingress: `/api`, `/mcp` → backend; everything else → SPA (fallback to `index.html`)
- [ ] `AUTH_MODE=oidc` (never `mock` in production — mock login lets anyone pick a demo identity)
