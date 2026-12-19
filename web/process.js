// «Процесс» of a task (CONCEPT.md §2.14, owner 2026-12-19): the comments and the work log as one timeline. Pure: no DOM —
// tested in node. A work line read from a comment points at it (`note`) and stands under it; any other line — added by
// hand, an old untyped phrase, a comment gone — stands by itself at its time.

const timeOf = (item) => Date.parse(item.kind === 'comment' ? item.view.event.ts : item.line.at);

// → [{ kind: 'comment', view, lines } | { kind: 'line', line }], the oldest first; lines under a comment keep their order.
export function processItems(comments, works = []) {
  const byNote = new Map(comments.map((view) => [view.id, []]));
  const loose = [];
  for (const line of works) {
    if (line.note && byNote.has(line.note)) byNote.get(line.note).push(line);
    else loose.push(line);
  }
  const items = [...comments.map((view) => ({ kind: 'comment', view, lines: byNote.get(view.id) })), ...loose.map((line) => ({ kind: 'line', line }))];
  return items.map((item, index) => ({ item, index })).sort((a, b) => timeOf(a.item) - timeOf(b.item) || a.index - b.index).map(({ item }) => item);
}

// Whether words hold something to lay out into work lines: `hint` — `measure_hint` of registry/works.json (case ignored).
export function measurable(text, hint) {
  if (!text || !hint) return false;
  try { return new RegExp(hint, 'iu').test(text); } catch { return false; }
}

// The count on the tab: comments and the lines that stand by themselves.
export const processCount = (items) => items.length;

// A comment's words.
export const commentText = (view) => String(view.text ?? view.event?.payload?.text ?? '');
