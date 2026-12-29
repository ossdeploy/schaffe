import { describe, expect, it } from 'vitest';
import { EnvError, loadEnv } from '../../src/env.js';

const base = {
  DATABASE_URL: 'postgres://schaffe:schaffe@localhost:6741/schaffe_localhost',
  POSTGREST_URL: 'http://localhost:6742/',
  PGRST_JWT_SECRET: 'a'.repeat(48),
  SESSION_SECRET: 'b'.repeat(48),
  PUBLIC_BASE_URL: 'http://localhost:6744',
  AUTH_MODE: 'mock',
};

describe('loadEnv', () => {
  it('applies defaults', () => {
    const env = loadEnv({ ...base, OIDC_ISSUER: '', LOG_LEVEL: '' });
    expect(env.PORT).toBe(6743);
    expect(env.POSTGREST_URL).toBe('http://localhost:6742');
    expect(env.OIDC_SCOPES).toBe('openid profile email');
    expect(env.OIDC_CALLBACK_PATH).toBe('/api/auth/callback');
    expect(env.OIDC_GROUP_HR).toBe('schaffe-hr');
    expect(env.OIDC_ISSUER).toBeUndefined();
  });

  it('fails with readable messages and without values', () => {
    try {
      loadEnv({ ...base, SESSION_SECRET: 'short-secret', AUTH_MODE: 'oidc', OIDC_ISSUER: 'http://idp.example.com/realms/x' });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(EnvError);
      const message = (err as Error).message;
      expect(message).toContain('SESSION_SECRET: must be at least 32 characters');
      expect(message).toContain('OIDC_CLIENT_ID: is required when AUTH_MODE=oidc');
      expect(message).not.toContain('OIDC_CLIENT_SECRET');
      expect(message).toContain('OIDC_ISSUER: must use https');
      expect(message).not.toContain('short-secret');
    }
  });

  it('has a separate host for courses, or none', () => {
    expect(loadEnv(base).SCORM_BASE_URL).toBe('http://scorm.localhost:6743');
    expect(loadEnv({ ...base, PUBLIC_BASE_URL: 'https://hr.example.com' }).SCORM_BASE_URL).toBeUndefined();
    expect(() => loadEnv({ ...base, PUBLIC_BASE_URL: 'https://hr.example.com', SCORM_BASE_URL: 'https://hr.example.com:8443' })).toThrow('another host name');
  });

  it('uses oidc unless mock is set, and accepts a complete config', () => {
    const env = loadEnv({
      ...base,
      AUTH_MODE: '',
      OIDC_ISSUER: 'https://auth.example.com/realms/acme',
      OIDC_CLIENT_ID: 'schaffe',
      OIDC_CLIENT_SECRET: 's3cret',
    });
    expect(env.AUTH_MODE).toBe('oidc');
    expect(env.OIDC_ISSUER).toBe('https://auth.example.com/realms/acme');
  });
});
