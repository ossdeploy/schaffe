import assert from 'node:assert/strict';
import { test } from 'node:test';
import { goalTalk } from '../src/lib/goal-talk.ts';

const talk = (id, status, day, cadence = 'annual', person_id = 'mia') => ({ id, status, cadence, person_id, scheduled_at: `${day}T10:00:00` });
const find = (talks, period = 'year', start = '2026-01-01', end = '2026-12-31') => goalTalk(talks, 'mia', period, start, end)?.id;

test('the talk of a period: held, else planned, else missed', () => {
  const missed = talk('missed', 'missed', '2026-02-01');
  const planned = talk('planned', 'scheduled', '2026-11-01');
  const held = talk('held', 'completed', '2026-03-01');
  assert.equal(find([planned, missed, held]), 'held');
  assert.equal(find([missed, planned]), 'planned');
  assert.equal(find([missed, talk('x', 'cancelled', '2026-04-01')]), 'missed');
});

test('only this person, this period and its kind of talk count', () => {
  assert.equal(find([talk('a', 'completed', '2025-12-31'), talk('b', 'completed', '2026-05-01', 'annual', 'tom'), talk('c', 'completed', '2026-05-01', 'quarterly')]), undefined);
  assert.equal(find([talk('q1', 'completed', '2026-03-31', 'quarterly'), talk('q2', 'scheduled', '2026-04-01', 'quarterly')], 'quarter', '2026-04-01', '2026-06-30'), 'q2');
});
