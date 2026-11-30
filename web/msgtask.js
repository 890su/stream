// The quick task under a message (CONCEPT.md §5, owner 2026-11-30): «☑+» in the icon row under a message opens a sheet
// over the input — the title (the message's start, selected) and the participant tiles of the task card
// (participants.js) on a draft: the interlocutor as Участник (the tile's icon changes the role, × takes out, «+» adds),
// me as author, responsible and executor, the interlocutor's counterparty from the directory (who the service is for).
// «Создать» makes the task with this message in it; the message stays in its conversation. Nothing is written before
// «Создать»: the tiles change the draft. interlocutorOf, quickDraft, applyDraft and quickCreate carry no DOM.
import { partyOfEvent, PARTY_LABELS } from './parties.js';
import { chatParties } from './peoplerow.js';
import { personOf } from './contacts.js';
import { snippet } from './projection.js';
import { participantsBlock } from './participants.js';
import { backStack } from './backclose.js';

const outside = (party) => Boolean(party) && !Object.hasOwn(PARTY_LABELS, party);

// Whom the message is with: its author when not me; for my message — the one other person of a private conversation;
// none for my message in a group or my own note.
export function interlocutorOf(view, conversation) {
  const author = partyOfEvent(view.event);
  if (outside(author)) return author;
  if (!conversation || conversation.group) return null;
  const others = chatParties(conversation).filter(outside);
  return others.length === 1 ? others[0] : null;
}

// The draft the sheet opens with: { title, roles, counterparty }.
export function quickDraft(view, { conversation = null, people = [] } = {}) {
  const party = interlocutorOf(view, conversation);
  const person = party ? personOf(party, people) : null;
  return {
    title: snippet(view).slice(0, 120),
    roles: { author: 'me', responsible: 'me', executors: ['me'], members: party ? [party] : [] },
    counterparty: person?.roles?.find((role) => role.counterparty)?.counterparty ?? null,
  };
}

// A change the tiles would save on a task, applied to the draft: roles by key, the counterparty; the rest (muted, the
// triage's counterparty options) means nothing for a task not made yet.
export function applyDraft(draft, change) {
  return {
    ...draft,
    roles: change.roles ? { ...draft.roles, ...change.roles } : draft.roles,
    counterparty: change.counterparty !== undefined ? change.counterparty : draft.counterparty,
  };
}

// The task_change that creates the task, or null without a title.
export function quickCreate(draft, messageId, title) {
  const name = String(title ?? '').trim().slice(0, 200);
  if (!name) return null;
  return { op: 'create', title: name, status: 'todo', add: [messageId], roles: draft.roles, ...(draft.counterparty ? { counterparty: draft.counterparty } : {}) };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(className, text, onClick, label) {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onClick;
  if (label) node.setAttribute('aria-label', label);
  return node;
}

let current = null; // the open sheet's close, so a second «☑+» replaces it

// ctx: { conversation, views (for names), people, counterparties, savePerson, saveCounterparty,
//   create(change) → Promise<boolean> — true when the task was queued }
export function openQuickTask(view, ctx) {
  current?.();
  let draft = quickDraft(view, ctx);
  const layer = element('div', 'recipient-sheet-layer quick-task-layer');
  const sheet = element('div', 'recipient-sheet quick-task');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', 'Новая задача');
  const input = Object.assign(document.createElement('input'), { className: 'details-input quick-task-title', value: draft.title, placeholder: 'Название задачи', maxLength: 200 });
  input.setAttribute('aria-label', 'Название задачи');
  const people = element('div', 'quick-task-people');
  const task = () => ({ id: `quick-${view.id}`, roles: draft.roles, counterparty: draft.counterparty, muted: [], messages: [view.id] });
  const draw = () => people.replaceChildren(participantsBlock(task(), {
    views: ctx.views ?? [], people: ctx.people ?? [], counterparties: ctx.counterparties ?? [], menuGroup: 'quick',
    savePerson: ctx.savePerson, saveCounterparty: ctx.saveCounterparty,
    save: (change) => { draft = applyDraft(draft, change); draw(); return Promise.resolve(true); },
  }));
  draw();

  const remove = () => { layer.remove(); document.removeEventListener('keydown', onKey); current = null; };
  const release = backStack?.opened(remove); // the system back (Android) closes it
  const close = () => { remove(); release?.(); };
  const onKey = (event) => { if (event.key === 'Escape') close(); };
  let busy = false;
  const submit = async () => {
    const change = quickCreate(draft, view.id, input.value);
    if (!change) { input.focus(); return; }
    if (busy) return;
    busy = true;
    if (await ctx.create(change)) close(); else busy = false;
  };
  input.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); submit(); } });

  const footer = element('div', 'archive-sheet-footer');
  footer.append(button('chip suggest', 'Создать', submit), button('chip suggest muted', 'Отмена', close));
  sheet.append(element('p', 'recipient-sheet-title', 'Новая задача из сообщения'), input, people, footer);
  layer.onclick = (event) => { if (event.target === layer) close(); };
  document.addEventListener('keydown', onKey);
  layer.append(sheet);
  document.body.append(layer);
  current = close;
  input.focus();
  input.select();
  return close;
}
