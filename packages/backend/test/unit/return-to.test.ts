import { describe, expect, it } from 'vitest';
import { sanitizeReturnTo } from '../../src/lib/return-to.js';

describe('sanitizeReturnTo', () => {
  it.each([
    ['/', '/'],
    ['/people', '/people'],
    ['/people/6f1c2a8e-3b7d-4c55-9a51-0d2e8f4b7c10?tab=history#x', '/people/6f1c2a8e-3b7d-4c55-9a51-0d2e8f4b7c10?tab=history#x'],
    ['/org-units?q=a%20b', '/org-units?q=a%20b'],
    ['/a/../b', '/b'],
  ])('keeps relative path %s', (input, expected) => {
    expect(sanitizeReturnTo(input)).toBe(expected);
  });

  it.each([
    ['https://evil.example/'],
    ['http://localhost:6744/people'],
    ['//evil.example'],
    ['//evil.example/path'],
    ['/\\evil.example'],
    ['\\\\evil.example'],
    ['/\t/evil.example'],
    ['/\n/evil.example'],
    ['/ /evil.example'],
    ['javascript:alert(1)'],
    ['people'],
    ['data:text/html,x'],
    [''],
  ])('rejects %j', (input) => {
    expect(sanitizeReturnTo(input)).toBe('/');
  });

  it('rejects overly long paths', () => {
    expect(sanitizeReturnTo('/' + 'a'.repeat(3000))).toBe('/');
  });

  it('rejects non-strings and uses the fallback', () => {
    expect(sanitizeReturnTo(undefined)).toBe('/');
    expect(sanitizeReturnTo(['/people'])).toBe('/');
    expect(sanitizeReturnTo(42, '/people')).toBe('/people');
  });
});
