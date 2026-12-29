import assert from 'node:assert/strict';
import { test } from 'node:test';
import { axisTicks, buildTimeline, placeAnnotations } from '../src/lib/timeline.ts';

const person = { start_date: '2020-03-01', end_date: null, end_reason: null };
const attr = (attribute_key, value, valid_from, valid_to = null) => ({ attribute_key, value, valid_from, valid_to, is_current: valid_to === null });
const unit = (org_unit_name, valid_from, valid_to = null) => ({ is_primary: true, org_unit_id: org_unit_name, org_unit_name, valid_from, valid_to });
const levels = [attr('employment_level', 100, '2024-01-01'), attr('employment_level', 50, '2022-01-01', '2023-12-31'), attr('employment_level', 100, '2020-03-01', '2021-12-31')];
const build = (attributes = [], memberships = [], p = person) => buildTimeline(p, attributes, memberships, [], '2026-01-01');

test('events: start, capacity down and up, leave, org change, in order', () => {
  const t = build([...levels, attr('parental_leave', true, '2021-06-01', '2021-12-31')], [unit('B', '2023-01-01'), unit('A', '2020-03-01', '2022-12-31')]);
  assert.deepEqual(t.events.map((e) => [e.date, e.kind, e.detail]), [
    ['2020-03-01', 'start', 'A · 100 %'],
    ['2021-06-01', 'leave', 'until 2021-12-31'],
    ['2022-01-01', 'capacity', '100 % → 50 %'],
    ['2023-01-01', 'unit', 'A → B'],
    ['2024-01-01', 'capacity', '50 % → 100 %'],
  ]);
});

test('other absences carry no reason', () => {
  const t = build([attr('out_of_office', true, '2025-01-01', '2025-02-28')]);
  assert.deepEqual([t.events[1].kind, t.events[1].detail], ['absence', 'until 2025-02-28']);
});

test('a record that only continues the previous one is no change', () => {
  const t = build([], [unit('A', '2020-03-01', '2021-12-31'), unit('A', '2022-01-01')]);
  assert.equal(t.events.length, 1);
  assert.deepEqual(t.spans.map((s) => [s.from, s.to]), [['2020-03-01', null]]);
});

test('retirement: near is on the axis, far away does not stretch it', () => {
  const near = build([attr('retirement_date', '2027-06-30', '2025-01-01')]);
  assert.ok(!near.retirementOffScale && near.to > '2027-06-30');
  const far = build([attr('retirement_date', '2050-06-30', '2025-01-01')]);
  assert.ok(far.retirementOffScale && far.to < '2028-01-01');
  assert.equal(far.events.at(-1).kind, 'retirement');
});

test('somebody who left: the axis ends soon after the last day, not today', () => {
  const t = build([], [], { ...person, end_date: '2021-03-01', end_reason: 'Resignation' });
  assert.ok(t.to < '2021-06-01');
  assert.equal(t.events.at(-1).detail, 'Resignation');
});

test('axis: at most ten ticks', () => {
  assert.deepEqual(axisTicks('2020-03-01', '2023-02-01').map((x) => x.label), ['2020-07', '2021-01', '2021-07', '2022-01', '2022-07', '2023-01']);
  for (const to of ['2020-04-01', '2025-01-01', '2060-01-01']) assert.ok(axisTicks('2020-03-01', to).length <= 10);
});

test('annotations: both sides are used, no text covers another text or stem', () => {
  assert.deepEqual(placeAnnotations([0], 28), [{ side: 'top', level: 0 }]);
  assert.equal(new Set(placeAnnotations([0, 50], 28).map((p) => p.side)).size, 2);
  for (const xs of [[0, 1, 2, 3, 40, 41], [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100], [0, 27, 28, 29, 100]]) {
    const places = placeAnnotations(xs, 28);
    places.forEach((a, i) =>
      places.forEach((b, j) => {
        if (j > i && a.side === b.side && b.level >= a.level) assert.ok(xs[i] + 28 <= xs[j], `${xs[i]} covers ${xs[j]}`);
      }),
    );
  }
});
