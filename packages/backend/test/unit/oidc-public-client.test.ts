import { expect, it } from 'vitest';
import { loadEnv } from '../../src/env.js';
import { OidcService } from '../../src/lib/oidc.js';
import { startFakeOidc } from '../helpers/fake-oidc.js';

it('signs in without a client secret, with PKCE alone', async () => {
  const idp = await startFakeOidc({ publicClient: true });
  try {
    const oidc = new OidcService(loadEnv({
      DATABASE_URL: 'postgres://localhost/unused',
      POSTGREST_URL: 'http://localhost:6742',
      PGRST_JWT_SECRET: 'a'.repeat(48),
      SESSION_SECRET: 'b'.repeat(48),
      PUBLIC_BASE_URL: 'http://localhost:6744',
      AUTH_MODE: 'oidc',
      OIDC_ISSUER: idp.issuer,
      OIDC_CLIENT_ID: idp.clientId,
      OIDC_CLIENT_SECRET: '',
    }));
    const { url, transaction } = await oidc.buildLoginUrl('/');
    const authorize = await fetch(url, { redirect: 'manual' });
    const callback = new URL(authorize.headers.get('location')!);
    const identity = await oidc.handleCallback(Object.fromEntries(callback.searchParams), transaction);
    expect(identity.sub).toBe('u-1');
    expect(idp.tokenRequests[0]!.has('client_secret')).toBe(false);
    expect(idp.tokenRequests[0]!.get('code_verifier')).toBeTruthy();
  } finally {
    await idp.close();
  }
});
