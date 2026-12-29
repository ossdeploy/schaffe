import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

// Keeps docs/features complete: a page in the navigation needs a feature page, a feature page needs pictures that exist.
const root = path.resolve(import.meta.dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const files = fs.readdirSync(path.join(root, 'docs/features')).filter((f) => f.endsWith('.md'));
const pages = files.map((name) => ({ name, text: read(`docs/features/${name}`) }));
const links = (text) => [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]);

test('every page in the navigation is explained', () => {
  const addresses = [...read('packages/frontend/src/components/layout/nav.tsx').matchAll(/\bto: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(addresses.length > 10, 'no addresses found in nav.tsx');
  for (const to of addresses) assert.ok(pages.some((p) => p.text.includes(`\`${to}\``)), `no page in docs/features mentions \`${to}\``);
});

test('every feature page has a picture, is in the index, and its links lead somewhere', () => {
  const index = links(read('docs/features/README.md'));
  for (const { name, text } of pages) {
    assert.match(text, /!\[[^\]]+\]\(\.\.\/screenshots\//, `${name} has no picture`);
    assert.ok(name === 'README.md' || index.includes(name), `${name} is missing in docs/features/README.md`);
    for (const link of links(text)) {
      const [file, anchor] = link.split('#');
      const target = path.join('docs/features', file);
      assert.ok(fs.existsSync(path.join(root, target)), `${name}: ${link} does not exist`);
      const headings = anchor ? [...read(target).matchAll(/^#+ (.+)$/gm)].map((m) => m[1].toLowerCase().replaceAll(' ', '-')) : [];
      assert.ok(!anchor || headings.includes(anchor), `${name}: no heading for ${link}`);
    }
  }
});

test('the script takes every picture there is', () => {
  const shots = [...read('packages/frontend/scripts/screenshots.mjs').matchAll(/^ {2}\['([a-z0-9-]+)', /gm)].map((m) => `${m[1]}.png`);
  assert.deepEqual(fs.readdirSync(path.join(root, 'docs/screenshots')).sort(), shots.sort());
});
