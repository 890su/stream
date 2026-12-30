// Marks: what tells about a message without changing it (2026-12-30) — the owner's and the channel's read marks
// (`read_up_to`, older `read_message` and `read`), the other side's receipts (§8.4) and the outcome of sending a reply
// (`action_result`). They are most of what arrives live, so the model keeps them apart (feedmodel.js): a new mark is
// folded here and written onto its message's view, and the journal is not folded again. Any order of the same marks
// gives the same result, so a mark folded now and the same mark in a full rebuild agree. Pure: tested in node.
const READ_OPS = new Set(['read', 'read_message', 'read_up_to']);
const RECEIPT_RANK = { delivered: 1, read: 2 };
const text = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const order = (a, b) => (Date.parse(a.ts) - Date.parse(b.ts)) || text(a.received_at ?? '￿', b.received_at ?? '￿');
const latest = (known, event) => (!known || order(known, event) < 0 ? event : known);

export const isMark = (event) => event?.kind === 'receipt' || event?.kind === 'action_result'
  || (event?.kind === 'correction' && READ_OPS.has(event.payload?.data?.op));

export const createMarks = () => ({ seen: new Set(), reads: new Map(), receipts: new Map(), deliveries: new Map() });

// Folds mark events in (an event already folded is skipped); returns the ids of the messages they are about.
export function addMarks(marks, events) {
  const touched = new Set();
  for (const event of events) {
    if (!isMark(event) || marks.seen.has(event.id)) continue;
    marks.seen.add(event.id);
    if (event.kind === 'action_result') {
      const id = event.payload?.data?.action?.source_event;
      if (id) { marks.deliveries.set(id, latest(marks.deliveries.get(id), event)); touched.add(id); }
      continue;
    }
    const id = event.payload?.ref?.id;
    if (!id) continue;
    touched.add(id);
    // Read over delivered, the first time each came (receipts.js).
    if (event.kind === 'receipt') {
      const state = event.payload?.data?.receipt?.state;
      const previous = marks.receipts.get(id);
      if (RECEIPT_RANK[state] && (!previous || RECEIPT_RANK[state] > RECEIPT_RANK[previous.state] || (state === previous.state && event.ts < previous.at))) marks.receipts.set(id, { state, at: event.ts });
      continue;
    }
    const read = marks.reads.get(id) ?? {};
    const mine = event.author === 'me';
    switch (event.payload.data.op) {
      case 'read': read.read = latest(read.read, event); break; // «Прочитано» (CONCEPT.md §2.5): incoming up to this message
      case 'read_message': read.exact = true; if (mine) read.exactMine = latest(read.exactMine, event); break;
      // Read up to this message in its own native chat (readchat.js); mine or the channel's.
      case 'read_up_to': read.upTo = true; if (mine) read.upToMine = latest(read.upToMine, event); break;
      default: break;
    }
    marks.reads.set(id, read);
  }
  return touched;
}

// Writes the marks of these message ids onto their views (`views` — Map id → view); a message not loaded yet waits for
// the rebuild that brings it. A reply to a messenger is «отправляется» until its channel reports.
export function showMarks(marks, views, ids) {
  for (const id of ids) {
    const view = views.get(id);
    if (!view) continue;
    const read = marks.reads.get(id);
    if (read?.read) { view.read = true; view.readAt = read.read.ts; }
    if (read?.exact) { view.exactRead = true; if (read.exactMine) view.exactReadAt = read.exactMine.ts; }
    if (read?.upTo) { view.readUpTo = true; if (read.upToMine) view.readUpToAt = read.upToMine.ts; }
    const outbound = view.event.payload?.data?.outbound;
    if (outbound) {
      const result = marks.deliveries.get(id);
      const action = result?.payload.data.action;
      view.delivery = action ? { status: action.status, error: action.error ?? null, action: result.payload.ref.id, connector: outbound.connector }
        : { status: 'approved', error: null, action: null, connector: outbound.connector };
    }
    const receipt = marks.receipts.get(id);
    if (receipt && view.event.author === 'me') view.receipt = receipt;
  }
}
