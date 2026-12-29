/**
 * OIDC relying party (openid-client v6) — OSS Deploy / Keycloak compatible:
 * confidential client (public without OIDC_CLIENT_SECRET), authorization code flow + PKCE S256, nonce + state, discovery via
 * `${OIDC_ISSUER}/.well-known/openid-configuration`, RP-initiated logout via `end_session_endpoint`.
 * Bearer access tokens of API clients are verified against the issuer JWKS with jose.
 */
import * as client from 'openid-client';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import type { Env } from '../env.js';
import { isLocalHttpUrl } from '../env.js';
import { extractGroups } from './roles.js';

/** Short-lived login transaction, stored in the signed httpOnly `schaffe_oidc` cookie. */
export interface LoginTransaction {
  state: string;
  nonce: string;
  codeVerifier: string;
  returnTo: string;
  /** issued at (ms) */
  iat: number;
}

export interface OidcIdentity {
  sub: string;
  email: string | null;
  name: string | null;
  groups: string[];
  idToken: string | null;
}

export const LOGIN_TRANSACTION_MAX_AGE_S = 600;

export class OidcService {
  private configPromise: Promise<client.Configuration> | null = null;
  private jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
  private readonly audiences: string[];

  constructor(private readonly env: Env) {
    this.audiences = (env.OIDC_ACCESS_TOKEN_AUDIENCE ?? env.OIDC_CLIENT_ID ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  get redirectUri(): string {
    return `${this.env.PUBLIC_BASE_URL}${this.env.OIDC_CALLBACK_PATH}`;
  }

  get postLogoutRedirectUri(): string {
    return `${this.env.PUBLIC_BASE_URL}/login`;
  }

  /** Discovery is lazy and cached; a failed discovery is retried on the next call. */
  config(): Promise<client.Configuration> {
    if (!this.configPromise) {
      const { OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET } = this.env;
      if (!OIDC_ISSUER || !OIDC_CLIENT_ID) throw new Error('OIDC is not configured');
      const insecure = isLocalHttpUrl(OIDC_ISSUER);
      this.configPromise = client
        .discovery(new URL(OIDC_ISSUER), OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, undefined, {
          ...(insecure ? { execute: [client.allowInsecureRequests] } : {}),
          timeout: 10,
        })
        .catch((err: unknown) => {
          this.configPromise = null;
          throw err;
        });
    }
    return this.configPromise;
  }

  async buildLoginUrl(returnTo: string): Promise<{ url: string; transaction: LoginTransaction }> {
    const config = await this.config();
    const transaction: LoginTransaction = {
      state: client.randomState(),
      nonce: client.randomNonce(),
      codeVerifier: client.randomPKCECodeVerifier(),
      returnTo,
      iat: Date.now(),
    };
    const url = client.buildAuthorizationUrl(config, {
      redirect_uri: this.redirectUri,
      response_type: 'code',
      scope: this.env.OIDC_SCOPES,
      state: transaction.state,
      nonce: transaction.nonce,
      code_challenge: await client.calculatePKCECodeChallenge(transaction.codeVerifier),
      code_challenge_method: 'S256',
    });
    return { url: url.href, transaction };
  }

  /** Validates the authorization response, redeems the code (PKCE) and reads id_token + UserInfo claims. */
  async handleCallback(query: Record<string, string>, transaction: LoginTransaction): Promise<OidcIdentity> {
    const config = await this.config();
    const currentUrl = new URL(this.redirectUri);
    for (const [k, v] of Object.entries(query)) currentUrl.searchParams.set(k, v);
    const tokens = await client.authorizationCodeGrant(config, currentUrl, {
      pkceCodeVerifier: transaction.codeVerifier,
      expectedState: transaction.state,
      expectedNonce: transaction.nonce,
      idTokenExpected: true,
    });
    const idClaims = tokens.claims();
    if (!idClaims) throw new Error('IdP returned no id_token');
    let claims: Record<string, unknown> = { ...idClaims };
    if (config.serverMetadata().userinfo_endpoint && tokens.access_token) {
      // Keycloak puts groups into id_token, access token and UserInfo; UserInfo wins when available.
      const userinfo = await client.fetchUserInfo(config, tokens.access_token, idClaims.sub);
      claims = { ...claims, ...userinfo };
    }
    return { ...this.identityFromClaims(claims, idClaims.sub), idToken: tokens.id_token ?? null };
  }

  /** RP-initiated logout URL (null if the IdP has no end_session_endpoint). */
  async endSessionUrl(idToken: string | null): Promise<string | null> {
    const config = await this.config();
    if (!config.serverMetadata().end_session_endpoint) return null;
    const params: Record<string, string> = {
      post_logout_redirect_uri: this.postLogoutRedirectUri,
      client_id: this.env.OIDC_CLIENT_ID ?? '',
    };
    if (idToken) params.id_token_hint = idToken;
    return client.buildEndSessionUrl(config, params).href;
  }

  /** Verifies an OIDC access token (JWT) against the issuer JWKS: signature, iss, exp, aud/azp. */
  async verifyAccessToken(token: string): Promise<OidcIdentity> {
    const config = await this.config();
    const meta = config.serverMetadata();
    if (!meta.jwks_uri) throw new Error('IdP has no jwks_uri');
    this.jwks ??= createRemoteJWKSet(new URL(meta.jwks_uri));
    const { payload } = await jwtVerify(token, this.jwks, { issuer: meta.issuer, clockTolerance: 5 });
    if (!this.audienceMatches(payload)) throw new Error('access token audience mismatch');
    if (!payload.sub) throw new Error('access token without sub');
    return { ...this.identityFromClaims(payload as Record<string, unknown>, payload.sub), idToken: null };
  }

  private audienceMatches(payload: JWTPayload): boolean {
    if (this.audiences.length === 0) return true;
    const aud = Array.isArray(payload.aud) ? payload.aud : payload.aud ? [payload.aud] : [];
    const azp = typeof payload.azp === 'string' ? payload.azp : undefined;
    return this.audiences.some((a) => aud.includes(a) || a === azp);
  }

  private identityFromClaims(claims: Record<string, unknown>, sub: string): Omit<OidcIdentity, 'idToken'> {
    const str = (key: string): string | null => (typeof claims[key] === 'string' && claims[key] ? (claims[key] as string) : null);
    // people and role grants are matched by e-mail: an unverified address must not become someone else's identity
    const email = claims.email_verified === true ? str('email') : null;
    const name =
      str('name') ??
      ([str('given_name'), str('family_name')].filter(Boolean).join(' ') || null) ??
      str('preferred_username') ??
      email;
    return { sub, email: email?.toLowerCase() ?? null, name: name ?? str('preferred_username') ?? email, groups: extractGroups(claims, this.env.OIDC_GROUPS_CLAIM) };
  }
}
