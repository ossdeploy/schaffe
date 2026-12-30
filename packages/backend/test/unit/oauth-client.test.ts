import { describe, expect, it } from 'vitest';
import { clientFrom, clientIdFor, isAllowedRedirect, matchesRedirect } from '../../src/lib/oauth-client.js';

describe('self-registered OAuth clients', () => {
  it('only accepts redirects that cannot run code or leave the encryption', () => {
    for (const ok of ['https://claude.ai/api/mcp/auth_callback', 'http://localhost:3118/callback', 'http://127.0.0.1/cb', 'cursor://anysphere.cursor-mcp/oauth/callback']) expect(isAllowedRedirect(ok), ok).toBe(true);
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'http://evil.ossdeploy.com/cb', 'http://localhost.evil.com/cb', 'http://localhost@evil.com/', 'https://a@b.com/', 'https://a.com/#x', 'nonsense']) expect(isAllowedRedirect(bad), bad).toBe(false);
  });

  it('matches exactly, but any port on the same computer', () => {
    expect(matchesRedirect(['http://localhost:1/cb'], 'http://localhost:2/cb')).toBe(true);
    expect(matchesRedirect(['http://localhost:1/cb'], 'http://localhost:2/other')).toBe(false);
    expect(matchesRedirect(['http://localhost:1/cb'], 'http://127.0.0.1:1/cb')).toBe(false);
    expect(matchesRedirect(['https://a.com/cb'], 'https://a.com:444/cb')).toBe(false);
  });

  it('a client ID is only valid with our signature', () => {
    const client = { name: 'Claude', redirectUris: ['https://claude.ai/cb'] };
    const id = clientIdFor(client, 'key');
    expect(clientFrom(id, 'key')).toEqual(client);
    expect(clientFrom(id, 'other key')).toBeNull();
    for (const bad of ['', '.', 'x.y', `${Buffer.from('["x",["https://evil.com"]]').toString('base64url')}.${id.split('.')[1]}`]) expect(clientFrom(bad, 'key'), bad).toBeNull();
  });
});
