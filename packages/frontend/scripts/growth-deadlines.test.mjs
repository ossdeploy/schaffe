import assert from 'node:assert/strict';
import { test } from 'node:test';
import { growthDeadlines } from '../src/lib/growth-deadlines.ts';

const now = new Date('2026-06-15T12:00:00');
const templates = [{ id: 'tpl', sections: [{ key: 'a', owner: 'person' }, { key: 'b', owner: 'host' }] }];
const talk = (over) => ({
  id: 't', template_id: 'tpl', status: 'scheduled', scheduled_at: '2026-06-20T10:00:00', prep_shared_at: '2026-06-17T10:00:00',
  completed_at: null, person_ack_at: null, summary: null, person_id: 'mia', person_name: 'Mia', host_name: 'Jonas', person_prep: {}, host_prep: null, ...over,
});
const run = (over, me, items = []) => growthDeadlines([talk(over)], items, templates, me, now).map((d) => `${d.day} ${d.kind} ${d.state}`);

test('the person prepares and talks, the host also writes the summary', () => {
  assert.deepEqual(run({}, 'mia'), ['2026-06-17 prep open', '2026-06-20 talk open']);
  assert.deepEqual(run({}, 'jonas'), ['2026-06-17 prep open', '2026-06-20 talk open', '2026-07-04 summary open']);
});

test('prep is done once my sections are filled, and overdue only until the talk', () => {
  assert.equal(run({ person_prep: { a: 'text' } }, 'mia')[0], '2026-06-17 prep done');
  assert.equal(run({ prep_shared_at: '2026-06-14T10:00:00' }, 'mia')[0], '2026-06-14 prep overdue');
  assert.deepEqual(run({ scheduled_at: '2026-05-20T10:00:00' }, 'jonas'), ['2026-05-20 talk open', '2026-06-03 summary overdue']);
});

test('only the person acknowledges, and only a written summary', () => {
  const done = { status: 'completed', scheduled_at: '2026-05-20T10:00:00', completed_at: '2026-05-20T10:00:00', summary: 'Good' };
  assert.deepEqual(run(done, 'mia'), ['2026-05-20 talk done', '2026-06-03 ack overdue']);
  assert.deepEqual(run(done, 'jonas'), ['2026-05-20 talk done', '2026-06-03 summary done']);
  assert.deepEqual(run({ ...done, summary: null }, 'jonas'), ['2026-05-20 talk done']);
  assert.deepEqual(run({ ...done, person_ack_at: '2026-05-21' }, 'mia'), ['2026-05-20 talk done', '2026-06-03 ack done']);
  assert.deepEqual(run({ ...done, summary: null }, 'mia'), ['2026-05-20 talk done']);
});

test('what is done knows when', () => {
  const t = talk({ status: 'completed', scheduled_at: '2026-05-20T10:00:00', completed_at: '2026-05-22T10:00:00', summary: 'Good', person_ack_at: '2026-05-25T10:00:00' });
  const at = (me) => growthDeadlines([t], [], templates, me, now).at(-1).doneAt;
  assert.equal(at('mia'), '2026-05-25T10:00:00');
  assert.equal(at('jonas'), '2026-05-22T10:00:00');
});

test('action items count with a due date', () => {
  const items = [{ id: 'i', talk_id: 't', title: 'Book', due_date: '2026-06-01' }, { id: 'j', talk_id: 't', title: 'Later', due_date: null }];
  assert.equal(run({}, 'mia', [{ ...items[0], status: 'done' }])[0], '2026-06-01 item done');
  assert.equal(run({}, 'mia', items)[0], '2026-06-01 item overdue');
  assert.equal(run({}, 'mia', items).length, 3);
});
