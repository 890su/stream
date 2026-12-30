// How a query matches a text in the one search (CONCEPT.md §5 «Search»): every word, case and «ё»/«е» aside; a number by its
// digits. Shared by the app (search.js) and the server's search of the journal (src/store/search.ts); no DOM.
export const fold = (text) => String(text ?? '').toLowerCase().replaceAll('ё', 'е');
const digits = (text) => String(text ?? '').replace(/\D/g, '');

// { words, number } — every word must be there; a query of digits (3 and more) also matches a number written any way.
export function queryOf(text) {
  const plain = fold(text).trim();
  return { words: plain.split(/\s+/).filter(Boolean), number: /^[+\d ()./-]+$/.test(plain) && digits(plain).length >= 3 ? digits(plain) : '' };
}

export const hasQuery = (query) => query.words.length > 0;

export function matches(text, query, points = []) {
  if (!hasQuery(query)) return false;
  const plain = fold(text);
  return query.words.every((word) => plain.includes(word)) || Boolean(query.number && points.some((point) => digits(point).includes(query.number)));
}

// The part of a long text around its first found word, «…» where it was cut.
export function snippet(text, query, size = 110) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (flat.length <= size) return flat;
  const plain = fold(flat);
  const at = Math.max(0, Math.min(...query.words.map((word) => plain.indexOf(word)).filter((index) => index >= 0), flat.length));
  const start = Math.max(0, Math.min(at - Math.floor(size / 3), flat.length - size));
  return `${start ? '…' : ''}${flat.slice(start, start + size).trim()}${start + size < flat.length ? '…' : ''}`;
}
