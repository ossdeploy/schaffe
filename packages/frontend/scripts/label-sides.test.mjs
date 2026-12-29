import assert from 'node:assert/strict';
import { test } from 'node:test';
import { labelSides } from '../src/lib/label-sides.ts';

test('a lone point has its label on the right', () => {
  assert.deepEqual(labelSides([{ x: 0, y: 0, text: 'Freiburg  80' }]), ['right']);
});

test('close points get different sides', () => {
  const sides = labelSides([
    { x: 0, y: 0, text: 'Freiburg  80' },
    { x: 31, y: -2, text: 'Munich  23' },
    { x: 6, y: 7, text: 'Zurich  14' },
  ]);
  assert.deepEqual(sides, ['left', 'right', 'bottom']);
});
