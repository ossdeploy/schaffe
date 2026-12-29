/** Finds who is responsible for a problem by the words it shares with descriptions. */
export interface Described {
  /** name of the unit or job; counts double */
  title: string;
  text: string;
}

const STOP = new Set(
  ('a an and any are at be but by can do does for from get has have how i in is me my need not of on or our problem question that the their them there they this to we what when where who whom why will with you your ' +
    'aber als am an auf bei brauche das dem den der des die ein eine einen einer er es für fur habe hat ich ihr im ist kann kein keine man mein meine mich mir mit nicht oder sie sind und uns von was wer wie wir wo zu zum zur').split(' '),
);
const words = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
/** invoices, invoicing, invoice → invoic */
const stem = (w: string) => (w.length > 5 ? w.replace(/(ing|ed|es|en|er|s|e)$/, '') : w.length === 5 ? w.replace(/s$/, '') : w);
// short words such as "IT" or "HR" only match as a whole
const hits = (term: string, w: string) => (term.length <= 3 ? w === term : w.startsWith(term));

/**
 * Best matches first; rare words count more, clearly weaker matches are left out.
 * shortcut: matches words, not meaning ("salary" does not find "payroll"); use embeddings or the LLM gateway when that is not enough.
 */
export function findResponsible<T extends Described>(entries: T[], problem: string, limit = 10): T[] {
  const terms = [...new Set(words(problem).filter((w) => w.length > 1 && !STOP.has(w)).map(stem))];
  const docs = entries.map((entry) => ({ entry, title: words(entry.title), text: words(entry.text), score: 0 }));
  for (const term of terms) {
    const found = docs.filter((d) => [...d.title, ...d.text].some((w) => hits(term, w)));
    for (const d of found) d.score += Math.log(1 + docs.length / found.length) * (d.title.some((w) => hits(term, w)) ? 2 : 1);
  }
  const ranked = docs.filter((d) => d.score > 0).sort((a, b) => b.score - a.score);
  return ranked
    .filter((d) => d.score >= ranked[0]!.score * 0.4)
    .slice(0, limit)
    .map((d) => d.entry);
}
