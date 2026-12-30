import { phoneLabel } from './phonebubble.js';

// Folds journal events into what the feed shows (CONCEPT.md §2.4). Pure: no DOM, no storage.
// Messages keep their original event; corrections change only the view, latest correction wins.
import { phoneNumber } from './parties.js';

const SMS_NUMBER = /^\+?\d{6,15}$/; // the phone sends to a national number too

const RECEIPT_RANK = { delivered: 1, read: 2 };

const text = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const order = (a, b) => (Date.parse(a.ts) - Date.parse(b.ts)) || text(a.received_at ?? '￿', b.received_at ?? '￿');
// The same order for a whole list, each time read once (a date read at every comparison was a tenth of the model).
function byTime(items, eventOf = (item) => item) {
  return items.map((item) => { const event = eventOf(item); return { item, at: Date.parse(event.ts), got: event.received_at ?? '￿' }; })
    .sort((a, b) => (a.at - b.at) || text(a.got, b.got)).map((entry) => entry.item);
}

// Where a message belongs for the source filter (drawer.js): my own notes, a messenger account, the phone, the system.
// A reply sent to Telegram from the feed belongs to that account's conversation; Viber and WhatsApp are sources of
// their own.
export function sourceKey(event) {
  const data = event?.payload?.data ?? {};
  if (data.telegram) return `telegram:${data.telegram.account}`;
  if (data.viber || data.outbound?.connector === 'viber') return 'viber';
  if (data.whatsapp || data.outbound?.connector?.startsWith('whatsapp_')) return 'whatsapp';
  if (data.email || data.outbound?.connector?.startsWith('email_')) return 'email';
  if (data.outbound?.connector === 'sms') return 'phone';
  if (data.outbound) return `telegram:${data.outbound.connector.replace(/^telegram_/, '')}`;
  if (event?.source === 'android_phone') return 'phone';
  if (event?.kind === 'system' || event?.kind === 'action_result' || event?.kind === 'receipt' || event?.author === 'system') return 'system';
  return 'me';
}

// The messenger chat a message belongs to (CONCEPT.md §8.2), or null: { key, account, chat_id, title, group }.
// A Viber chat (account 'viber') is answered by its phone: chat_id is the phone, empty when Viber hides it.
export function chatOf(event) {
  const data = event?.payload?.data ?? {};
  // A person's comment in a task of the tasks app (project app stage 3): answered by a comment in that task, channel «Задачи».
  if (data.comment && String(event.author ?? '').startsWith('contact:user:')) {
    const user = event.author.slice(13);
    return { key: `tasks|${user}|${data.comment.task}`, account: 'tasks', chat_id: user, task: data.comment.task, title: data.comment.name || 'Человек', group: false };
  }
  if (data.viber) {
    const v = data.viber;
    return { key: `viber|${v.phone ?? v.chat}`, account: 'viber', chat_id: v.phone ?? '', title: v.chat, group: Boolean(v.group) };
  }
  if (data.outbound?.connector === 'viber') {
    return { key: `viber|${data.outbound.chat_id}`, account: 'viber', chat_id: data.outbound.chat_id, title: data.outbound.chat_title || data.outbound.chat_id, group: false };
  }
  // A mailbox chat (account `email_<key>`, CONCEPT.md §8.5) is the other side's address; it carries the subject and the
  // letter to answer, so a reply goes «Re: …» in the same thread (outbound.js).
  if (data.email) {
    const m = data.email;
    return { key: `${m.account}|${m.address}`, account: m.account, chat_id: m.address, title: (event.author !== 'me' && m.from_name) || m.address, group: false,
      subject: m.subject, message_id: m.message_id };
  }
  if (data.outbound?.connector?.startsWith('email_')) {
    const o = data.outbound;
    return { key: `${o.connector}|${o.chat_id}`, account: o.connector, chat_id: o.chat_id, title: o.chat_title || o.chat_id, group: false, subject: o.subject };
  }
  // A WhatsApp chat (account `whatsapp_<account>`, the connector's name) is answered by its phone, like Viber;
  // without one (an anonymous LID address) it is keyed by its address and cannot be answered from the feed.
  if (data.whatsapp) {
    const w = data.whatsapp;
    const account = `whatsapp_${w.account}`;
    return { key: `${account}|${w.phone ?? w.jid}`, account, chat_id: w.phone ?? '', title: w.chat, group: false };
  }
  if (data.outbound?.connector?.startsWith('whatsapp_')) {
    const o = data.outbound;
    return { key: `${o.connector}|${o.chat_id}`, account: o.connector, chat_id: o.chat_id, title: o.chat_title || o.chat_id, group: false };
  }
  // An SMS chat is its number (answered by the phone companion, CONCEPT.md §8.1); a sender without a number — none.
  if (event.kind === 'sms' && data.sms) {
    const number = phoneNumber(data.sms.number);
    return SMS_NUMBER.test(number) ? { key: `sms|${number}`, account: 'sms', chat_id: number, title: (data.sms.name ?? '').trim() || number, group: false } : null;
  }
  if (data.outbound?.connector === 'sms') {
    const o = data.outbound;
    return { key: `sms|${o.chat_id}`, account: 'sms', chat_id: o.chat_id, title: o.chat_title || o.chat_id, group: false };
  }
  if (data.telegram) {
    const t = data.telegram;
    return { key: `${t.account}|${t.chat_id}`, account: t.account, chat_id: t.chat_id, title: t.chat_title || t.from_name || 'Чат', group: t.chat_type === 'group' };
  }
  if (data.outbound) {
    const account = data.outbound.connector.replace(/^telegram_/, '');
    return { key: `${account}|${data.outbound.chat_id}`, account, chat_id: data.outbound.chat_id, title: data.outbound.chat_title || 'Чат', group: data.outbound.chat_id.startsWith('-') };
  }
  return null;
}

// The SMS chat of a call's number: a call and an SMS of one number are one channel (owner, 2026-11-30) — a number that
// only called can be answered by SMS. A hidden caller or a name without a number — none. Not a chat of the call itself:
// chatOf(call) stays null, so a call is labelled a call, not an SMS.
export function callChatOf(event) {
  if (event?.kind !== 'call') return null;
  const call = event.payload?.data?.call ?? {};
  const number = phoneNumber(call.number);
  return SMS_NUMBER.test(number) ? { key: `sms|${number}`, account: 'sms', chat_id: number, title: (call.name ?? '').trim() || number, group: false } : null;
}

export function project(events, pendingIds = new Set()) {
  const views = new Map();
  const corrections = [];
  const deliveries = new Map(); // reply event id -> the latest action_result for it
  const receipts = new Map(); // own message id -> { state, at }: delivered / read by the other side (CONCEPT.md §8.4)
  const conversationOnly = new Set();
  const verdicts = new Map(); // message id -> { unfinished, ts }: the triage verdict on the batch it ends (queue.js)
  for (const event of events) {
    if (event.kind === 'correction') { corrections.push(event); continue; }
    if (event.kind === 'triage_result') {
      const triage = event.payload?.data?.triage;
      // The newest result about a message decides (`messages` — all it covered; «Разобрать заново» looks again).
      for (const id of triage?.messages ?? []) conversationOnly.delete(id);
      for (const id of triage?.conversation_only ?? []) conversationOnly.add(id);
      if (triage?.last_message) verdicts.set(triage.last_message, { unfinished: triage.unfinished ?? null, ts: event.ts });
      continue;
    }
    // Folded separately (taskfold.js, projects.js, contacts.js).
    if (['task_change', 'project_change', 'contact_change', 'counterparty_change', 'context_change', 'work_type_change', 'task_kind_change', 'goal_change', 'filter_change', 'view_change', 'day_review'].includes(event.kind)) continue;
    // Not a message: read over delivered, the first time each came (receipts.js).
    if (event.kind === 'receipt') {
      const state = event.payload?.data?.receipt?.state;
      const id = event.payload?.ref?.id;
      const previous = receipts.get(id);
      if (id && RECEIPT_RANK[state] && (!previous || RECEIPT_RANK[state] > RECEIPT_RANK[previous.state] || (state === previous.state && event.ts < previous.at))) receipts.set(id, { state, at: event.ts });
      continue;
    }
    if (event.kind === 'action_result') {
      const action = event.payload?.data?.action;
      const previous = action?.source_event && deliveries.get(action.source_event);
      if (action?.source_event && (!previous || order(previous, event) < 0)) deliveries.set(action.source_event, event);
      continue;
    }
    views.set(event.id, {
      id: event.id, event, text: event.payload?.text ?? '', tags: event.payload?.tags ?? [], richText: event.payload?.data?.rich_text ?? null,
      edited: false, archived: false, deleted: false, read: false, history: [], snoozes: [], requeues: [], refs: null, remind: null, pending: pendingIds.has(event.id), replyTo: null, replies: 0,
      // The message this one continues (CONCEPT.md §2.5): the owner's choice at capture, changed later by link/unlink.
      continues: event.payload?.data?.continuation?.on ? event.payload.data.continuation.target : null,
    });
  }
  for (const correction of byTime(corrections)) {
    const view = views.get(correction.payload?.ref?.id);
    if (!view) continue; // its message is not loaded yet; it is applied once the message arrives
    if (pendingIds.has(correction.id)) view.pending = true;
    switch (correction.payload?.data?.op) {
      case 'edit':
        view.richText = correction.payload.data?.rich_text ?? null;
        view.history.push({ text: view.text, tags: view.tags, ts: correction.ts });
        view.text = correction.payload.text ?? '';
        view.tags = correction.payload.tags ?? [];
        view.edited = true;
        break;
      case 'archive': view.archived = true; break;
      case 'unarchive': view.archived = false; break;
      case 'delete': view.deleted = true; break;
      case 'restore': view.deleted = false; break;
      case 'link': view.continues = correction.payload.data.target; view.unlinked = false; break;
      case 'unlink': view.continues = null; view.unlinked = true; break;
      case 'topic': view.topicTitle = correction.payload.data.title.trim(); break;
      // A topic is archived on its first message; the whole chain follows it (feed.js, drawer.js).
      case 'topic_archive': view.topicArchived = true; break;
      case 'topic_unarchive': view.topicArchived = false; break;
      // Deleted by its author in Telegram: the message stays, marked (CONCEPT.md §8.2).
      case 'remote_delete': view.remoteDeleted = true; break;
      // «Отвечено» on a conversation (CONCEPT.md §2.5): nothing up to this message waits for me.
      case 'answered': view.answered = true; view.answeredAt = correction.ts; break;
      case 'unanswered': view.answered = false; break;
      // A message split off its chat into a conversation of its own (task manager spec; «Вернуть в беседу» undoes).
      case 'split': view.split = true; break;
      case 'unsplit': view.split = false; break;
      // The queue (CONCEPT.md §2.5): «⏱ Отложить» and «↧ В конец очереди» stack up; their undo takes the last one off.
      case 'snooze': view.snoozes.push({ at: correction.ts, until: correction.payload.data.until }); break;
      case 'unsnooze': view.snoozes.pop(); break;
      case 'requeue': view.requeues.push(correction.ts); break;
      case 'unrequeue': view.requeues.pop(); break;
      // A note's people and counterparties, and when it comes back (CONCEPT.md §2.13, notes.js).
      case 'refs': view.refs = { people: correction.payload.data.people ?? [], counterparties: correction.payload.data.counterparties ?? [] }; break;
      case 'remind': view.remind = { until: correction.payload.data.until }; break;
      case 'unremind': view.remind = null; break;
      case 'note_style': view.noteStyle = { ...view.noteStyle, ...correction.payload.data.note_style }; break;
      // «Прочитано» (CONCEPT.md §2.5): the owner has seen incoming up to this message.
      case 'read': view.read = true; view.readAt = correction.ts; break;
      case 'read_message': view.exactRead = true; if (correction.author === 'me') view.exactReadAt = correction.ts; break;
      // Read up to this message in its own native chat (readchat.js); mine or the channel's.
      case 'read_up_to': view.readUpTo = true; if (correction.author === 'me') view.readUpToAt = correction.ts; break;
      // My answer to the AI's question (askline.js) names its latest message: it and what came before are dealt with.
      case 'answer_question': view.decided = true; view.decidedAt = correction.ts; break;
      default: break;
    }
  }
  // A reply to a messenger: «отправляется» until the bot (or the Viber bridge) reports, then «в Telegram» / «в Viber»
  // or «не отправлено».
  for (const view of views.values()) {
    if (!view.event.payload?.data?.outbound) continue;
    const result = deliveries.get(view.id);
    const action = result?.payload.data.action;
    const connector = view.event.payload.data.outbound.connector;
    view.delivery = action ? { status: action.status, error: action.error ?? null, action: result.payload.ref.id, connector } : { status: 'approved', error: null, action: null, connector };
  }
  for (const [id, receipt] of receipts) { const view = views.get(id); if (view && view.event.author === 'me') view.receipt = receipt; }
  for (const view of views.values()) {
    if (conversationOnly.has(view.id)) view.conversationOnly = true;
    if (verdicts.has(view.id)) view.verdict = verdicts.get(view.id);
    const parentId = view.event.reply_to;
    if (!parentId) continue;
    const parent = views.get(parentId);
    if (parent && !view.deleted) parent.replies += 1;
    view.replyTo = !parent ? { id: parentId, missing: true } : parent.deleted ? { id: parentId, deleted: true } : { id: parentId, text: parent.text, event: parent.event };
  }
  return byTime([...views.values()], (view) => view.event);
}

// One line for a quote or a reply bar.
export function snippet(view) {
  if (!view || view.missing) return 'Сообщение';
  if (view.deleted) return 'Удалённое сообщение';
  const text = (view.text ?? '').trim().replace(/\s+/g, ' ');
  if (text) return text.length > 80 ? `${text.slice(0, 79)}…` : text;
  const kind = view.event?.kind;
  if (kind === 'call') { const label = phoneLabel(view.event); return `${label.title} · ${label.who}`; }
  return kind === 'voice' ? 'Голосовое' : kind === 'photo' ? 'Фото' : kind === 'file' ? 'Файл' : kind === 'call' ? 'Звонок' : kind === 'sms' ? 'SMS' : 'Сообщение';
}

// Every message connected to `id` through replies and continuations (until topics exist, the "related" ones).
export function related(views, id) {
  const byId = new Map(views.map((view) => [view.id, view]));
  const parentOf = (view) => [view.event.reply_to, view.continues].find((target) => target && byId.has(target) && target !== view.id);
  const rootOf = (view) => {
    const seen = new Set();
    let parent;
    while ((parent = parentOf(view)) && !seen.has(view.id)) { seen.add(view.id); view = byId.get(parent); }
    return view.id;
  };
  const start = byId.get(id);
  if (!start) return [];
  const root = rootOf(start);
  return views.filter((view) => !view.deleted && rootOf(view) === root);
}

// Versions of one message, oldest (the source) first, the current one last.
export function versions(view) {
  const list = view.history.map((item, index) => ({ text: item.text, tags: item.tags, at: index === 0 ? view.event.ts : view.history[index - 1].ts }));
  list.push({ text: view.text, tags: view.tags, at: view.history.length ? view.history.at(-1).ts : view.event.ts });
  return list.map((item, index) => ({ ...item, label: index === 0 ? (list.length === 1 ? 'Без правок' : 'Исходное') : index === list.length - 1 ? 'Текущая' : `Редакция ${index}` }));
}

// One bubble = a message and the messages that continue it right after it. Time alone never joins messages:
// several unrelated things are often written within a minute (decisions.md, 2026-11-14). `apart(view)` — a side that
// never shares a bubble with the other one (a note and a message, notes.js).
export function bursts(views, apart = () => false) {
  const groups = [];
  let previous;
  for (const view of views) {
    if (previous && view.continues === previous.id && !view.replyTo && apart(view) === apart(previous)) groups.at(-1).push(view); else groups.push([view]);
    previous = view;
  }
  return groups;
}

// For every message in a chain of two or more (replies and continuations): the chain, its title and the message's position in it.
// One pass, the same chains as related() gives for each message: every view's root is found once and views are
// grouped by it (related() per view rebuilt the index and walked all views — quadratic, seconds on a phone).
export function chains(views, apart = () => false) {
  const byId = new Map(views.map((view) => [view.id, view]));
  // A note hung on a message is its comment, not a topic with it (`apart`, as in bursts).
  const parentOf = (view) => [view.event.reply_to, view.continues].find((target) => target && byId.has(target) && target !== view.id && apart(view) === apart(byId.get(target)));
  const rootOf = (view) => {
    const seen = new Set();
    let parent;
    while ((parent = parentOf(view)) && !seen.has(view.id)) { seen.add(view.id); view = byId.get(parent); }
    return view.id;
  };
  const groups = new Map();
  for (const view of views) {
    if (view.deleted) continue;
    const root = rootOf(view);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(view);
  }
  const result = new Map();
  for (const chain of groups.values()) {
    if (chain.length < 2) continue;
    const root = chain[0];
    const ids = chain.map((entry) => entry.id);
    chain.forEach((item, index) => result.set(item.id, { ids, index, root: root.id, title: root.topicTitle || snippet(root), named: Boolean(root.topicTitle), archived: Boolean(root.topicArchived) }));
  }
  return result;
}
