// The head of an open conversation on a phone (owner, 2026-12-01, review docs/reviews/2026-12-01-mobile-ui-review.md
// step 1): one row — ←, the name with one quiet line under it, ⏱ 🗄 ⋮. The line under the name is the conversation's
// task (a tap opens it; «+N» when there are more), else how long it waits. The topic line keeps a row of its own only
// when it asks for a decision: the AI's question or its unconfirmed task with ✓ ✕. Pure — tested in node.

// `topic` — topicOf(conversation) or null; `questions` — the AI's waiting questions; `facts` — tileFacts or null;
// `snoozed` — the conversation is put off. { sub: { text, taskId } | null, row: boolean }
export function headParts({ topic = null, questions = [], facts = null, snoozed = false } = {}) {
  const tasks = topic?.tasks ?? [];
  const real = tasks.filter((task) => !task.unconfirmed);
  const row = questions.length > 0 || tasks.some((task) => task.unconfirmed);
  if (real.length) return { sub: { text: `${real[0].title}${real.length > 1 ? ` +${real.length - 1}` : ''}`, taskId: real[0].id }, row };
  const state = facts?.state || (snoozed ? 'отложена' : '');
  return { sub: state ? { text: state, taskId: null } : null, row };
}

// Bubbles of one series show the channel line once (review U-2): in a conversation the side tells who wrote, so the
// line shows when the channel changes; elsewhere (the feed, a task's thread) when the author or the channel does.
// `items` — [{ channel, author, break }] in order (`break` — a date pill before it); returns, for each, whether its
// line is shown.
export function seriesHeads(items, { inConversation = false } = {}) {
  let previous = null;
  return items.map((item) => {
    const key = item.channel ? (inConversation ? item.channel : `${item.author}|${item.channel}`) : null;
    const shown = !key || item.break || key !== previous;
    previous = key;
    return shown;
  });
}
