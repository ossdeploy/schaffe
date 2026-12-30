/**
 * Commits what is staged and raises the version with it:
 *   pnpm commit "feat(goals): achievement range per person" ["more text"]
 * `feat` raises the middle number, `fix` the last one, other types none; below 1.0.0 a breaking change (`!`) raises the
 * middle number too. Raising is not releasing: only a tag publishes an image, see `pnpm release:prepare`.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function parse(message) {
  const m = /^([a-z]+)(?:\(([a-z0-9-]+)\))?(!)?: (.+)/.exec(message);
  return m && { type: m[1], scope: m[2], breaking: Boolean(m[3]), text: m[4] };
}

/** The version after a commit, or the same one if the commit does not raise it. */
export function nextVersion(version, { type, breaking }) {
  const [major, minor, patch] = version.split('.').map(Number);
  if (breaking && major > 0) return `${major + 1}.0.0`;
  if (breaking || type === 'feat') return `${major}.${minor + 1}.0`;
  return type === 'fix' ? `${major}.${minor}.${patch + 1}` : version;
}

/** Puts an entry above the newest one. */
export function addEntry(changelog, version, date, { type, scope, breaking, text }) {
  const at = changelog.indexOf('\n## ');
  if (at < 0) throw new Error('CHANGELOG.md has no entry yet');
  const kind = breaking ? 'Breaking' : type === 'fix' ? 'Fixed' : 'New';
  return `${changelog.slice(0, at)}\n## ${version} (${date})\n\n- ${kind}${scope ? `, ${scope}` : ''}: ${text}\n${changelog.slice(at)}`;
}

const PACKAGES = ['package.json', ...['backend', 'cli', 'db', 'frontend', 'mcp', 'shared'].map((p) => `packages/${p}/package.json`)];
/** Every file with the current version, and how it stands there. deploy/ is not among them: it names the published version. */
const versionLines = (v) => [
  ...PACKAGES.map((file) => [file, `\n  "version": "${v}",\n`]),
  ['packages/backend/src/plugins/openapi.ts', `        version: '${v}',\n`],
  ['packages/mcp/src/server.ts', `export const SERVER_VERSION = '${v}';\n`],
];

function main([message, ...body]) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
  const fail = (text) => {
    console.error(text);
    process.exit(1);
  };
  process.chdir(fileURLToPath(new URL('..', import.meta.url)));
  const change = parse(message ?? '');
  if (!change) fail('usage: pnpm commit "feat(goals): what is new"   (types and rules: AGENTS.md, "Commits")');
  if (!git('diff', '--cached', '--name-only')) fail('Nothing is staged: git add the files of this task first.');

  const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
  const next = nextVersion(version, change);
  const before = new Map();
  if (next !== version) {
    const files = ['CHANGELOG.md', ...versionLines(version).map(([file]) => file)];
    const open = git('diff', '--name-only', '--', ...files);
    if (open) fail(`These files get the new version, but have changes that are not staged:\n${open}`);
    for (const file of files) before.set(file, readFileSync(file, 'utf8'));
    const after = new Map([['CHANGELOG.md', addEntry(before.get('CHANGELOG.md'), next, new Date().toLocaleDateString('sv'), change)]]);
    versionLines(version).forEach(([file, line], i) => {
      if (!before.get(file).includes(line)) fail(`${file}: expected the line: ${line.trim()}`);
      after.set(file, before.get(file).replace(line, versionLines(next)[i][1]));
    });
    for (const [file, text] of after) writeFileSync(file, text);
    git('add', '--', ...files);
  }
  try {
    execFileSync('git', ['commit', ...[message, ...body].flatMap((m) => ['-m', m])], { stdio: 'inherit' });
  } catch {
    for (const [file, text] of before) writeFileSync(file, text);
    if (before.size) git('add', '--', ...before.keys());
    fail('Not committed, the version stays as it was.');
  }
  console.log(next === version ? `version stays ${version}` : `version ${version} → ${next}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
