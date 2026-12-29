import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCoordinates } from '../src/lib/coordinates.ts';

test('coordinates as map services copy them', () => {
  assert.deepEqual(parseCoordinates('52.52, 13.405'), { latitude: 52.52, longitude: 13.405 });
  assert.deepEqual(parseCoordinates(' -33.86 151.2 '), { latitude: -33.86, longitude: 151.2 });
});

test('anything else is rejected', () => {
  for (const text of ['', '52.52', '95, 10', '10, 190', '52,52, 13,40', 'Berlin']) assert.equal(parseCoordinates(text), null, text);
});
