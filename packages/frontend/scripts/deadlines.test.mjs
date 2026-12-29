import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changes, clusterDays, setStep, stepWarnings } from '../src/lib/deadlines.ts';

const d = (starts_on, due_on) => ({ starts_on, due_on });
/** top managers in December, the next level in January */
const levels = {
  1: { performance_self: d('2026-12-01', '2026-12-07'), performance_manager: d('2026-12-08', '2026-12-14') },
  2: { performance_self: d('2027-01-01', '2027-01-07'), performance_manager: d('2027-01-08', '2027-01-14') },
};
const warn = (l, level, step, buffer = 14) => stepWarnings(l, level, step, buffer);

test('the right order gives no warning', () => {
  for (const level of [1, 2]) for (const step of ['performance_self', 'performance_manager']) assert.deepEqual(warn(levels, level, step), []);
});

test('a step before the previous one is due', () => {
  const l = setStep(levels, 1, 'performance_manager', d('2026-12-04', '2026-12-14'), false);
  assert.deepEqual(warn(l, 1, 'performance_manager'), ['Starts 3 days before “Self-evaluation” is due']);
});

test('a level before the one above is done, or too soon after it', () => {
  assert.deepEqual(warn(setStep(levels, 2, 'performance_self', d('2026-12-13', '2026-12-20'), false), 2, 'performance_self'), ['Starts 1 day before level 1 is done']);
  assert.deepEqual(warn(setStep(levels, 2, 'performance_self', d('2026-12-20', '2026-12-30'), false), 2, 'performance_self'), ['Only 6 days after level 1, 14 wanted']);
  assert.deepEqual(warn(levels, 2, 'performance_self', 18), []);
  assert.deepEqual(warn(levels, 2, 'performance_self', 19), ['Only 18 days after level 1, 19 wanted']);
});

test('growth talks do not wait for the level above', () => {
  const l = { 1: { growth_person: d(null, '2026-05-01') }, 2: { growth_person: d(null, '2026-03-01') } };
  assert.deepEqual(warn(l, 2, 'growth_person'), []);
});

test('levels below move along, only if wanted', () => {
  const moved = d('2026-12-04', '2026-12-10');
  assert.deepEqual(setStep(levels, 1, 'performance_self', moved, true)[2].performance_self, d('2027-01-04', '2027-01-10'));
  assert.deepEqual(setStep(levels, 1, 'performance_self', moved, false)[2], levels[2]);
  assert.deepEqual(setStep(levels, 1, 'performance_self', null, true)[2], levels[2]);
});

test('only differences are saved', () => {
  const saved = Object.entries(levels).flatMap(([level, steps]) => Object.entries(steps).map(([step, x]) => ({ id: `${level}-${step}`, period: 2026, level: Number(level), step, ...x })));
  assert.deepEqual(changes(saved, levels, 2026), { write: [], remove: [] });
  const draft = setStep(setStep(levels, 1, 'performance_self', null, false), 2, 'performance_self', d(null, '2027-01-07'), false);
  assert.deepEqual(changes(saved, draft, 2026), { write: [{ period: 2026, level: 2, step: 'performance_self', starts_on: null, due_on: '2027-01-07' }], remove: ['1-performance_self'] });
});

test('close dates become one mark', () => {
  assert.deepEqual(clusterDays([{ x: 1 }, { x: 2 }, { x: 2.9 }, { x: 3.5 }, { x: 9 }], 2).map((c) => c.map((x) => x.x)), [[1, 2, 2.9], [3.5], [9]]);
});
