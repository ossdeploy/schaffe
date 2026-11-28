import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { JwtCache, signPostgrestJwt, verifyPostgrestJwt } from '../../src/lib/jwt.js';

const SECRET = 'x'.repeat(40);
const decode = (token: string) => JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8'));

describe('signPostgrestJwt', () => {
  it('produces a valid HS256 JWT with the PostgREST claims', () => {
    const now = Date.UTC(2026, 10, 28, 12, 0, 0);
    const token = signPostgrestJwt(SECRET, { role: 'schaffe_hr', sub: 'p-1', email: 'a@b.c', name: 'A', groups: ['schaffe-hr'] }, 300, now);
    const [h, p, s] = token.split('.') as [string, string, string];
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')).toBe(s);
    expect(decode(token)).toEqual({
      role: 'schaffe_hr',
      sub: 'p-1',
      email: 'a@b.c',
      name: 'A',
      groups: ['schaffe-hr'],
      iat: now / 1000,
      exp: now / 1000 + 300,
    });
  });

  it('defaults groups to []', () => {
    expect(decode(signPostgrestJwt(SECRET, { role: 'schaffe_employee', sub: 's' })).groups).toEqual([]);
  });
});

describe('verifyPostgrestJwt', () => {
  it('accepts own tokens and rejects tampering, wrong secret, expiry, alg none', () => {
    const token = signPostgrestJwt(SECRET, { role: 'schaffe_employee', sub: 'p-1' }, 60);
    expect(verifyPostgrestJwt(SECRET, token)?.sub).toBe('p-1');
    expect(verifyPostgrestJwt('y'.repeat(40), token)).toBeNull();
    const [h, , s] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ role: 'schaffe_hr', sub: 'p-1', exp: 9999999999 })).toString('base64url');
    expect(verifyPostgrestJwt(SECRET, `${h}.${forged}.${s}`)).toBeNull();
    expect(verifyPostgrestJwt(SECRET, token, Date.now() + 61_000)).toBeNull();
    const none = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
    expect(verifyPostgrestJwt(SECRET, `${none}.${token.split('.')[1]}.`)).toBeNull();
    expect(verifyPostgrestJwt(SECRET, 'garbage')).toBeNull();
  });

  it('rejects unknown roles', () => {
    const token = signPostgrestJwt(SECRET, { role: 'postgres' as never, sub: 'x' });
    expect(verifyPostgrestJwt(SECRET, token)).toBeNull();
  });
});

describe('JwtCache', () => {
  it('reuses the token per key and mints per key', () => {
    const cache = new JwtCache(SECRET, 300);
    let calls = 0;
    const claims = () => {
      calls++;
      return { role: 'schaffe_employee' as const, sub: 'a' };
    };
    const a1 = cache.get('k1', claims);
    const a2 = cache.get('k1', claims);
    expect(a1).toBe(a2);
    expect(calls).toBe(1);
    cache.get('k2', claims);
    expect(calls).toBe(2);
    cache.delete('k1');
    cache.get('k1', claims);
    expect(calls).toBe(3);
    expect(decode(a1).exp - decode(a1).iat).toBe(300);
  });
});
