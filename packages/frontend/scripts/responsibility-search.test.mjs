import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findResponsible } from '../src/lib/responsibility-search.ts';

const entries = [
  { title: 'Finance', text: 'Pays invoices and closes the books.' },
  { title: 'IT', text: 'Laptops, accounts and access for all colleagues.' },
  { title: 'Core Services', text: 'Identity, billing and messaging services.' },
  { title: 'Personalabteilung', text: 'Verträge, Gehälter und Urlaub.' },
];
const find = (q) => findResponsible(entries, q).map((e) => e.title);

test('finds by words of the problem, in any form', () => {
  assert.deepEqual(find('Who can help with an invoice?'), ['Finance']);
  assert.deepEqual(find('my laptop is broken'), ['IT']);
  assert.deepEqual(find('Frage zum Vertrag'), ['Personalabteilung']);
  assert.deepEqual(find('Urlaub'), ['Personalabteilung']);
});

test('short names match only as a whole word', () => {
  assert.deepEqual(find('IT'), ['IT']);
});

test('nothing to search for finds nothing', () => {
  for (const q of ['', '  ', 'who is the', 'helicopter']) assert.deepEqual(find(q), []);
});
