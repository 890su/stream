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

// Work said by itself (quickwrite.js) makes several lines of one sentence: they stand as one record. Lines by hand stay apart.
export function joinWork(items) {
  const out = [];
  for (const item of items) {
    const last = out.at(-1);
    if (item.kind !== 'line') out.push(item);
    else if (last?.kind === 'work' && item.line.said && last.lines[0].said === item.line.said && last.lines[0].at === item.line.at) last.lines.push(item.line);
    else out.push({ kind: 'work', lines: [item.line] });
  }
  return out;
}

// Whether words hold something to lay out into work lines: `hint` — `measure_hint` of registry/works.json (case ignored).
export function measurable(text, hint) {
  if (!text || !hint) return false;
  try { return new RegExp(hint, 'iu').test(text); } catch { return false; }
}

// The page's «Ход работы» (owner, 2026-12-24): the records with the task's events between them by time. More than `keep` events in a row
// fold into one line that opens (`open` — the ids of the runs opened: the time of the first event); the last of them stays seen.
export function feedItems(records, log, { keep = 2, open = new Set() } = {}) {
  const all = [...records.map((item) => ({ item, at: timeOf(item) })), ...log.map((entry) => ({ item: { kind: 'event', entry }, at: Date.parse(entry.ts) }))]
    .map((entry, index) => ({ ...entry, index })).sort((a, b) => a.at - b.at || a.index - b.index).map(({ item }) => item);
  const out = [];
  for (let i = 0; i < all.length; i += 1) {
    if (all[i].kind !== 'event') { out.push(all[i]); continue; }
    let end = i;
    while (all[end + 1]?.kind === 'event') end += 1;
    const run = all.slice(i, end + 1);
    const id = run[0].entry.ts;
    if (run.length > keep + 1 && !open.has(id)) out.push({ kind: 'more', id, count: run.length - keep }, ...run.slice(-keep));
    else out.push(...run);
    i = end;
  }
  return out;
}

// A comment's words.
export const commentText = (view) => String(view.text ?? view.event?.payload?.text ?? '');
