import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chartOf, customDates } from '../src/lib/my-deadlines.ts';

const all = { performance: true, growth: true, goals: true, bonus: true };
const row = (about, step) => ({ about, step, period: 2026, starts_on: null, due_on: '2026-12-07' });
const rows = ['me', 'reports'].flatMap((about) => ['performance_self', 'performance_manager', 'growth_talk', 'goals_set', 'bonus_self'].map((step) => row(about, step)));
const steps = (chart, on = all) => chartOf(chart, rows, on).map((d) => d.key.split(':')[1]);

test('each deadline is in the chart of whoever has to do it', () => {
  // my manager evaluates me, my reports evaluate themselves: neither is mine to do
  assert.deepEqual(steps('employee'), ['performance_self', 'growth_talk', 'bonus_self']);
  assert.deepEqual(steps('manager'), ['performance_manager', 'growth_talk', 'goals_set']);
});

test('a feature that is switched off leaves nothing behind', () => {
  assert.deepEqual(steps('employee', { ...all, growth: false, goals: false, bonus: false }), ['performance_self']);
  assert.deepEqual(steps('manager', { ...all, goals: false }), ['performance_manager', 'growth_talk']);
});

test('a deadline of its own is written with its title', () => {
  assert.deepEqual(customDates([{ id: 'a', title: 'Inventory', description: null, starts_on: null, due_on: '2026-06-30' }]), [
    { key: 'a', day: '2026-06-30', from: null, process: null, label: 'Inventory', period: null },
  ]);
});
