import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { DEADLINE_PROCESSES, DEADLINE_STEPS } from '@schaffe/shared';
import { DE } from '../src/lib/i18n.de.ts';

const src = fileURLToPath(new URL('../src/', import.meta.url));

function keysOf(file) {
  const keys = [];
  const visit = (node) => {
    if (ts.isCallExpression(node) && /^tr(Parts)?$/.test(node.expression.getText())) {
      const [key] = node.arguments;
      if (ts.isStringLiteralLike(key)) keys.push(key.text);
    }
    if (ts.isJsxOpeningLikeElement(node) && node.tagName.getText() === 'NotFound') {
      const what = node.attributes.properties.find((a) => a.name?.getText() === 'what')?.initializer;
      if (what && ts.isStringLiteral(what)) keys.push(`${what.text} not found`);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true));
  return keys;
}

test('every text has a German translation', () => {
  const files = fs.readdirSync(src, { recursive: true }).filter((f) => /\.tsx?$/.test(f));
  const keys = files.flatMap((f) => keysOf(path.join(src, f)));
  assert.ok(keys.length > 1000);
  keys.push(...[...Object.values(DEADLINE_STEPS), ...Object.values(DEADLINE_PROCESSES)].map((d) => d.label));
  assert.deepEqual([...new Set(keys)].filter((k) => !(k in DE)), []);
});

test('a translation keeps the placeholders and the space around the text', () => {
  const shape = (s) => [...(s.match(/\{\w+\}/g) ?? []).sort(), /^\s/.test(s), /\s$/.test(s)];
  for (const [en, de] of Object.entries(DE)) assert.deepEqual(shape(de), shape(en), en);
});
