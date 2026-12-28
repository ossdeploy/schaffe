import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { mapExtent } from '../src/lib/map-extent.ts';

const world = JSON.parse(readFileSync(new URL('../src/assets/world.json', import.meta.url), 'utf8'));
const extent = (...codes) => mapExtent(codes.map((c) => world.features.find((f) => f.properties.name === c).properties.box));

test('one hemisphere: only the section with people', () => {
  const [west, south, east, north] = extent('DE', 'PT', 'SE');
  assert.ok(west > -15 && south > 30 && east < 30 && north < 75);
  assert.ok(extent('AU', 'NZ')[3] < 0);
});

test('north and south, or nobody: whole world', () => {
  assert.equal(extent('DE', 'BR'), null);
  assert.equal(extent('US', 'AU'), null);
  assert.equal(extent(), null);
});
