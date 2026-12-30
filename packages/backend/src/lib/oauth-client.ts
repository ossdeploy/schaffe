/**
 * Clients of the OAuth sign-in (AI assistants) register themselves. Nothing is stored: the client ID is the registration, signed.
 */
import crypto from 'node:crypto';

export interface OAuthClient {
  name: string;
  redirectUris: string[];
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
/** Desktop apps that open themselves. A list, because `javascript:` and the like would run in the browser. */
const APP_SCHEMES = new Set(['cursor:', 'vscode:', 'vscode-insiders:', 'windsurf:', 'claude:']);

export function isAllowedRedirect(uri: string): boolean {
  if (!URL.canParse(uri)) return false;
  const url = new URL(uri);
  if (url.hash || url.username || url.password) return false;
  return url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname)) || APP_SCHEMES.has(url.protocol);
}

/** Exact, except that a program on the same computer may listen on another port each time (RFC 8252). */
export function matchesRedirect(registered: string[], uri: string): boolean {
  if (registered.includes(uri)) return true;
  if (!isAllowedRedirect(uri)) return false;
  const withoutPort = (value: string) => {
    const url = new URL(value);
    if (url.protocol !== 'http:') return null;
    url.port = '';
    return url.href;
  };
  const wanted = withoutPort(uri);
  return wanted !== null && registered.some((r) => withoutPort(r) === wanted);
}

const sign = (payload: string, key: string) => crypto.createHmac('sha256', key).update(`oauth-client:${payload}`).digest('base64url');

export function clientIdFor(client: OAuthClient, key: string): string {
  const payload = Buffer.from(JSON.stringify([client.name, client.redirectUris])).toString('base64url');
  return `${payload}.${sign(payload, key)}`;
}

export function clientFrom(clientId: string, key: string): OAuthClient | null {
  const [payload = '', signature = ''] = clientId.split('.');
  const [a, b] = [Buffer.from(signature), Buffer.from(sign(payload, key))];
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const [name, redirectUris] = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as [string, string[]];
  return { name, redirectUris };
}

export const pkceMatches = (verifier: string, challenge: string): boolean => crypto.createHash('sha256').update(verifier).digest('base64url') === challenge;
