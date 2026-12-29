import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { mapExtent } from '../src/lib/map-extent.ts';

const world = JSON.parse(readFileSync(new URL('../src/assets/world.json', import.meta.url), 'utf8'));
const extent = (...codes) => mapExtent(codes.map((c) => world.features.find((f) => f.properties.name === c).properties.box));

test('one country: only that country', () => {
  const [west, south, east, north] = extent('DE');
  assert.ok(west > 3 && south > 45 && east < 18 && north < 57);
});

test('several countries: their continent', () => {
  const europe = extent('DE', 'CH', 'AT');
  assert.deepEqual(europe, [-25, 34, 45, 72]);
  assert.deepEqual(extent('PT', 'NO', 'GR', 'IS', 'UA'), europe);
  assert.ok(extent('US', 'CA', 'MX')[2] < 0);
  assert.ok(extent('AU', 'NZ')[3] <= 0);
  for (const pair of [['BR', 'AR'], ['KE', 'ZA'], ['JP', 'IN']]) assert.ok(extent(...pair), pair.join());
});

test('several continents, or nobody: whole world', () => {
  assert.equal(extent('DE', 'US'), null);
  assert.equal(extent('US', 'BR'), null);
  assert.equal(extent('DE', 'AU'), null);
  assert.equal(extent(), null);
});
