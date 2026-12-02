// The head of an open conversation on a phone (owner, 2026-12-01, review docs/reviews/2026-12-01-mobile-ui-review.md
// step 1): one row — ←, the name with one quiet line under it (how long it waits), ⏱ 🗄 ⋮. The conversation's tasks have
// a line of their own under it (chattasks.js, owner 2026-12-02). The topic line keeps a row only when it asks for a
// decision: the AI's question or its unconfirmed task with ✓ ✕. Pure — tested in node.

// `topic` — topicOf(conversation) or null; `questions` — the AI's waiting questions; `facts` — tileFacts or null;
// `snoozed` — the conversation is put off. { sub: text | null, row: boolean }
export function headParts({ topic = null, questions = [], facts = null, snoozed = false } = {}) {
  const row = questions.length > 0 || (topic?.tasks ?? []).some((task) => task.unconfirmed);
  return { sub: facts?.state || (snoozed ? 'отложена' : '') || null, row };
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
