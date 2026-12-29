import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { manifestTitle, packageTitle } from '../src/lib/scorm-title.ts';

const manifest = (title) => `<?xml version="1.0"?><manifest><metadata><title>Wrong</title></metadata><organizations default="o"><organization identifier="o">\n<title>${title}</title><item><title>Lesson</title></item></organization></organizations></manifest>`;

test('the title of the course, not of the metadata or a lesson', () => {
  assert.equal(manifestTitle(manifest('Fire &amp; safety\n  2026')), 'Fire & safety 2026');
  assert.equal(manifestTitle(manifest('<![CDATA[A < B]]>')), 'A < B');
  assert.equal(manifestTitle(manifest('')), null);
  assert.equal(manifestTitle('<adlcp:organization x="1"><imscp:title>N</imscp:title>'), 'N');
});

test('read from a zip, packed or not', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'scorm-'));
  try {
    writeFileSync(path.join(dir, 'a.txt'), 'x'.repeat(5000));
    writeFileSync(path.join(dir, 'imsmanifest.xml'), manifest('Zürich'.repeat(20)));
    // python is on every machine that builds this, zip is not
    for (const [name, method] of [['packed.zip', 8], ['stored.zip', 0]])
      execFileSync('python3', ['-c', `import zipfile\nwith zipfile.ZipFile('${name}','w',${method}) as z:\n  z.write('a.txt'); z.write('imsmanifest.xml')`], { cwd: dir });
    const files = ['packed.zip', 'stored.zip'].map((n) => new File([readFileSync(path.join(dir, n))], n));
    return Promise.all(files.map(async (f) => assert.equal(await packageTitle(f), 'Zürich'.repeat(20).slice(0, 200)))).finally(() => rmSync(dir, { recursive: true }));
  } catch (e) {
    rmSync(dir, { recursive: true });
    throw e;
  }
});

test('without a readable manifest: the name of the file', async () => {
  assert.equal(await packageTitle(new File(['no zip'], 'fire_safety-2026.zip')), 'fire safety 2026');
});
