import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chartOf } from '../src/lib/my-deadlines.ts';

const all = { performance: true, growth: true, goals: true, bonus: true };
const row = (about, step) => ({ about, step, period: 2026, starts_on: null, due_on: '2026-12-07' });
const rows = ['me', 'reports'].flatMap((about) => ['performance_self', 'performance_manager', 'growth_talk', 'goals_set', 'bonus_self'].map((step) => row(about, step)));
const own = [{ key: 'a', day: '2026-02-01', label: 'b', done: false, asManager: true }, { key: 'c', day: '2026-01-01', label: 'd', done: false, asManager: false }];
const steps = (chart, on = all) => chartOf(chart, rows, own, on).company.map((d) => d.key.split(':')[1]);

test('each deadline is in the chart of whoever has to do it', () => {
  // my manager evaluates me, my reports evaluate themselves: neither is mine to do
  assert.deepEqual(steps('employee'), ['performance_self', 'growth_talk', 'bonus_self']);
  assert.deepEqual(steps('manager'), ['performance_manager', 'growth_talk', 'goals_set']);
  assert.deepEqual(chartOf('manager', [], own, all).own.map((d) => d.key), ['a']);
  assert.deepEqual(chartOf('employee', [], own, all).own.map((d) => d.key), ['c']);
});

test('a feature that is switched off leaves nothing behind', () => {
  assert.deepEqual(steps('employee', { ...all, growth: false, goals: false, bonus: false }), ['performance_self']);
  assert.deepEqual(steps('manager', { ...all, goals: false }), ['performance_manager', 'growth_talk']);
});
