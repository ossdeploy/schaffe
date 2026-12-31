# OSS Deploy integration

The package is in `deploy/ossdeploy/` (`ossdeploy.toml`, Helm chart, product page); its format is documented by
`npx @ossdeploy/cli docs package`. The platform creates the Keycloak client and the secrets from `ossdeploy.toml`.
`deploy/compose.yml` runs the same image without OSS Deploy.

- **Image** (`Dockerfile`, published by `.github/workflows/image.yml` on a tag `vX.Y.Z`): one image with the API, the SPA
  (`FRONTEND_DIR`) and MCP; the command `migrate` runs the database migrations. It runs as uid 1000 with a read-only
  root file system (`/tmp` must be writable).
- **Pod**: init container `migrate`, the app, and PostgREST as a sidecar that listens on 127.0.0.1 only.
- **Database**: `[postgres.main]` in `ossdeploy.toml`, run by the platform. Its user may create roles, which the
  migrations need for those PostgREST switches to.
- **Backup and restore**: by the platform, which dumps the database. The dump has no roles; the migrations of the new
  installation create them before a restore. It includes the sessions, so sign-ins from the time of the backup work again.
- **Trainings**: SCORM courses need a second host name (`courseHost` in `chart/values.yaml`, `SCORM_BASE_URL` in the
  environment), see `00_implementation_plan.md` §18. OSS Deploy assigns one host per installation, so on OSS Deploy
  trainings can be created, uploaded and assigned, but not started. HR cannot record a result by hand.
- **Release**: raise `version` in `package.json`; `scripts/check-version.sh` (also run by CI) names every other file that must
  follow. Also raise `revision` in `ossdeploy.toml` if the last one is on OSS Deploy already.

## 1. Topology

```mermaid
flowchart LR
  browser[Browser / SPA] -->|https://schaffe.example.com| ingress
  apiclient[API / MCP client] -->|Bearer access token| ingress
  ingress --> backend["@schaffe/backend :6743 (API, MCP, SPA)"]
  backend -->|knex, owner role| pg[(Postgres)]
  backend -->|HS256 JWT per user| postgrest[PostgREST :3000]
  postgrest --> pg
  backend -->|discovery, token, userinfo, JWKS| keycloak[Keycloak realm of the tenant]
  browser -->|authorize / logout| keycloak
```

One public origin (`PUBLIC_BASE_URL`, e.g. `https://schaffe.example.com`) serves the SPA and the backend, so the
session cookie is first-party, `SameSite=Lax` works and no CORS is needed. PostgREST is reachable inside the pod only.

## 2. Groups → roles

| Keycloak group (claim `OIDC_GROUPS_CLAIM`, default `groups`) | Schaffe role (PostgREST JWT `role`) |
|---|---|
| `OIDC_GROUP_HR` (default `schaffe-hr`), with or without leading `/` | `schaffe_hr` — read + write |
| `OIDC_GROUPS_ADMIN` (default `tenant_owner,tenant_contributor`) | `schaffe_hr` — read + write, and manages role grants; can take HR from themselves on the page Access |
| anything else / no groups (e.g. `tenant_member`) | `schaffe_employee` — read all directory data |

Groups are read at every login and stored in the session; group changes take effect at the next login. Admins grant
roles in the app, see "Roles and grants" in `00_implementation_plan.md`. Users are mapped to people by `lower(email) = people.email`; a user without a person row can still log
in (`personId: null`, JWT `sub = "oidc:<keycloak sub>"`). Nobody is rejected for missing groups unless `OIDC_GROUPS_ALLOWED` is set.

## 3. Flow details (what Keycloak sees)

| Step | Request |
|---|---|
| Login | `GET /api/auth/login?returnTo=/people` → 302 `authorization_endpoint?response_type=code&client_id=…&redirect_uri=${PUBLIC_BASE_URL}/api/auth/callback&scope=openid profile email&state=…&nonce=…&code_challenge=…&code_challenge_method=S256`. State, nonce, PKCE verifier and `returnTo` live in the signed httpOnly cookie `schaffe_oidc` (Path = callback path, 10 min). |
| Callback | `GET /api/auth/callback?code=…&state=…&iss=…` → token request (client_secret_post, or no secret for a public client, + `code_verifier`), id_token validation (iss, aud, nonce, signature), UserInfo → session row + `schaffe_session` cookie (httpOnly, SameSite=Lax, Secure on https) → 302 `returnTo`. Failures → 302 `/login?error=…`. |
| Logout | `POST /api/auth/logout` → `{ redirectUrl: end_session_endpoint?post_logout_redirect_uri=${PUBLIC_BASE_URL}/login&client_id=…&id_token_hint=… }` |
| Command line, AI assistants | Nothing of their own: `/connect` uses the login above, then Schaffe issues its own token (`00_implementation_plan.md` §23). |
| API clients | `Authorization: Bearer <Keycloak access token>` on `/api/rest/*`, `/api/me`, `/mcp` — verified against the realm JWKS (`iss`, `exp`, signature, `aud`/`azp`). |

Reverse proxy requirements: forward `Host`/`X-Forwarded-*` (Fastify runs with `trustProxy`), do not strip the
`Cookie` header, allow streaming responses on `/mcp` and `/api/rest`.
