import { createElement, Fragment, type ReactNode } from 'react';
import { DE } from './i18n.de.ts';

export type Lang = 'en' | 'de';

const KEY = 'schaffe.lang';

// Read once, so labels in module constants are translated too: a change reloads the page (setLang).
function initial(): Lang {
  if (typeof document === 'undefined') return 'en'; // tests
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'de' || saved === 'en') return saved;
  } catch {
    // blocked storage: the browser decides
  }
  return navigator.language.startsWith('de') ? 'de' : 'en';
}

export const lang = initial();
if (typeof document !== 'undefined') document.documentElement.lang = lang;

export function setLang(next: Lang) {
  try {
    localStorage.setItem(KEY, next);
  } catch {
    return;
  }
  window.location.reload();
}

/** The English text is the key; `{name}` is replaced by `vars.name`. */
export function tr(en: string, vars?: Record<string, unknown>): string {
  const text = lang === 'de' ? (DE[en] ?? en) : en;
  return vars ? text.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match)) : text;
}

/** tr() for sentences with markup inside: `{name}` is replaced by the node `parts.name`. */
export function trParts(en: string, parts: Record<string, ReactNode>): ReactNode[] {
  return tr(en)
    .split(/\{(\w+)\}/)
    .map((s, i) => (i % 2 ? createElement(Fragment, { key: i }, parts[s]) : s));
}
