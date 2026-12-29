import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupByJob, splitTitle } from '../src/lib/career-ladder.ts';

const levels = ['Intern', 'Junior', '', 'Senior', 'Senior Staff', 'Principal'];

test('splits the level off a title', () => {
  assert.deepEqual(splitTitle('Senior Backend Engineer', levels), { job: 'Backend Engineer', level: 'Senior' });
  assert.deepEqual(splitTitle('Senior Staff Engineer', levels), { job: 'Engineer', level: 'Senior Staff' });
  assert.deepEqual(splitTitle('Intern – Marketing', levels), { job: 'Marketing', level: 'Intern' });
  assert.deepEqual(splitTitle('Accountant', levels), { job: 'Accountant', level: '' });
});

test('a level alone, or as part of a word, is a job', () => {
  assert.equal(splitTitle('Principal', levels).job, 'Principal');
  assert.equal(splitTitle('Internal Auditor', levels).job, 'Internal Auditor');
});

test('orders the titles of a job by the ladder', () => {
  const names = ['Principal Engineer', 'Engineer', 'Senior Engineer', 'Junior Engineer', 'Accountant'].map((name) => ({ name }));
  assert.deepEqual(groupByJob(names, levels).map((j) => [j.job, ...j.levels.map((l) => l.level)]), [['Accountant', ''], ['Engineer', 'Junior', '', 'Senior', 'Principal']]);
});
