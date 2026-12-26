// The rows of one conversation and of the Лента (feed.js): a cached bubble per message (redrawn only when its signature
// changes), a day pill when the day changes, a message and its continuations in one bubble, messages close in time
// standing closer, and the channel line once per series (chathead.js). A part of feed.js; `nodes` is the feed's cache.
import { isNote } from './notes.js';
import { createBubble, bubbleSignature } from './bubble.js';
import { commentLine } from './taskchat.js';
import { chains } from './projection.js';
import { dayKey, dayLabel } from './days.js';
import { seriesHeads } from './chathead.js';

// node(view, first) — the bubble of a message; the topic line goes once per bubble: on its first part. New ids go into
// `newcomers` once the feed has been drawn (`rendered()`), for the slide-in.
export function rowMaker(visible, { nodes, pending, inArchivedTopic, notebook, inside, tasksById, projects, onOpenTask, newcomers, rendered, load, notify, jump, limits }) {
  const chainOf = chains(visible, isNote);
  const nextOf = new Map();
  for (const view of visible) if (view.continues && !nextOf.has(view.continues)) nextOf.set(view.continues, view.id);
  return (view, first = true) => {
    const queuedEntry = pending.get(view.id);
    const chain = first ? chainOf.get(view.id) : undefined;
    const next = nextOf.get(view.id); // the message that continues this one, for "unlink" under it
    const faded = Boolean(view.archived || inArchivedTopic(view));
    const inNotes = notebook();
    // In a conversation, a comment says which task it is of (project app stage 3); a tap opens the task.
    const taskOfComment = inside && tasksById.get(view.event.payload?.data?.comment?.task);
    const taskLine = taskOfComment ? { ...commentLine(taskOfComment, projects, view.id), open: () => onOpenTask(taskOfComment.id) } : null;
    const signature = bubbleSignature(view, queuedEntry, chain) + (next ?? '') + faded + inNotes + (taskLine ? taskLine.text + taskLine.rows : '');
    let cached = nodes.get(view.id);
    if (!cached && rendered()) newcomers.push(view.id);
    if (!cached || cached.signature !== signature) {
      cached = { signature, node: createBubble(view, queuedEntry, { load: (reference) => load(reference, queuedEntry), notify, jump, chain, limits, next, faded, notebook: inNotes, taskLine }) };
      nodes.set(view.id, cached);
    }
    return cached.node;
  };
}

// The groups of bursts() as rows. A message and its continuations share one bubble; each keeps its own actions and history.
// Messages close in time only stand closer together (time alone is not a connection).
export function messageRows(groups, node, limits) {
  const children = [];
  let lastDay;
  let lastTs = 0;
  const pill = (date) => {
    if (dayKey(date) === lastDay) return;
    lastDay = dayKey(date);
    const node = document.createElement('div');
    node.className = 'date-pill';
    node.textContent = dayLabel(date);
    children.push(node);
  };
  for (const group of groups) {
    pill(new Date(group[0].event.ts));
    const close = Date.parse(group[0].event.ts) - lastTs <= limits.burst_gap_min * 60000;
    lastTs = Date.parse(group.at(-1).event.ts);
    let item;
    if (group.length === 1) item = node(group[0]);
    else {
      item = document.createElement('div');
      item.className = 'burst';
      item.append(...group.map((view, index) => node(view, index === 0)));
    }
    item.classList.toggle('close', close && children.at(-1)?.className !== 'date-pill');
    children.push(item);
  }
  return children;
}

// The channel line «Telegram PL · Анна» once per series, not on every bubble (chathead.js, review 2026-12-01).
export function markSeries(children, inside) {
  const series = [];
  let pillBefore = false;
  for (const child of children) {
    if (child.classList?.contains('date-pill')) { pillBefore = true; continue; }
    for (const bubble of child.classList?.contains('bubble') ? [child] : [...(child.querySelectorAll?.('.bubble') ?? [])]) {
      series.push({ bubble, channel: bubble.querySelector('.tg-head')?.dataset.channel ?? null, author: bubble.classList.contains('incoming') ? 'in' : 'out', break: pillBefore });
      pillBefore = false;
    }
  }
  const heads = seriesHeads(series, { inConversation: inside });
  series.forEach((item, index) => item.bubble.classList.toggle('series', !heads[index]));
}
