import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addEntry, nextVersion, parse } from './commit.mjs';

const next = (version, message) => nextVersion(version, parse(message));

test('the type of the commit decides the version', () => {
  assert.equal(next('0.3.4', 'feat(goals): x'), '0.4.0');
  assert.equal(next('0.3.4', 'fix: x'), '0.3.5');
  assert.equal(next('0.3.4', 'docs: x'), '0.3.4');
  assert.equal(next('0.3.4', 'refactor!: x'), '0.4.0');
  assert.equal(next('1.3.4', 'fix(api)!: x'), '2.0.0');
  assert.equal(next('1.3.4', 'feat: x'), '1.4.0');
});

test('other messages are no conventional commits', () => {
  assert.equal(parse('Release 0.2.0'), null);
  assert.equal(parse('feat:x'), null);
});

test('the newest entry comes first', () => {
  const log = addEntry('# Changelog\n\n## 0.1.0 (2026-01-01)\n\n- New: a\n', '0.1.1', '2026-01-02', parse('fix(goals): b'));
  assert.equal(log, '# Changelog\n\n## 0.1.1 (2026-01-02)\n\n- Fixed, goals: b\n\n## 0.1.0 (2026-01-01)\n\n- New: a\n');
});
