import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layoutDag } from '../src/lib/dag-layout.ts';

test('the box is exactly as large as the nodes, else the chart is stretched', () => {
  const node = (id) => ({ id, size: 20 });
  const edge = (source, target) => ({ source, target, primary: true });
  const l = layoutDag(
    ['co', 'a', 'b', 'c', ...'123456789'].map(node),
    [edge('co', 'a'), edge('co', 'b'), edge('co', 'c'), ...[...'1234567'].map((t) => edge('b', t)), edge('c', '8'), edge('c', '9')],
  );
  const ys = l.nodes.map((n) => n.y);
  assert.ok(Math.abs(Math.min(...ys)) < 1e-9);
  assert.ok(Math.abs(Math.max(...ys) - l.height) < 1e-9);
});
