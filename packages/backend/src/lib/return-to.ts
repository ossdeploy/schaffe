/**
 * `returnTo` handling for login redirects. Only same-origin relative paths are allowed to prevent
 * open redirects: `/people/123?tab=x` is fine, `//evil.example`, `/\evil.example`, `https://…`,
 * `javascript:…` and anything with control characters fall back to `/`.
 */
const MAX_LENGTH = 2048;
const DUMMY_ORIGIN = 'http://kollege.invalid';

export function sanitizeReturnTo(value: unknown, fallback = '/'): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_LENGTH) return fallback;
  if (!value.startsWith('/')) return fallback;
  // protocol-relative (`//host`) and backslash tricks (`/\host`, browsers treat `\` like `/`)
  if (value.startsWith('//') || value.includes('\\')) return fallback;
  // control characters / whitespace (tab, newline are stripped by URL parsers → `/\t/evil` becomes `//evil`)
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\s]/.test(value)) return fallback;
  let url: URL;
  try {
    url = new URL(value, DUMMY_ORIGIN);
  } catch {
    return fallback;
  }
  if (url.origin !== DUMMY_ORIGIN) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}
