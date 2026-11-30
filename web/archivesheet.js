// «Перед архивом — решить» (design 2026-11-25, Part 1): 🗄 on a conversation whose AI decisions are still open (an
// unconfirmed record, a question, a proposal — queue.js openAiItems) first shows this bottom sheet. Per item: ✓ / ✕
// (a question shows its options instead) and «Потом»; each choice acts at once and the item leaves the sheet.
// «В архив» then archives with whatever is left as «Потом»; «Отмена», Esc, the system back and a tap outside archive
// nothing.
// archiveDecisions and decisionActs carry no DOM; openArchiveSheet builds it.
import { openAiItems } from './queue.js';
import { askChoices, answerEvents } from './askline.js';
import { acceptEvents } from './proposals.js';
import { makeCorrection, makeTaskChange } from './shared.js';
import { fromV21 } from './questions.js';
import { isOpen } from './taskfold.js';
import { backStack } from './backclose.js';

// The conversation's open AI decisions: [{ kind: 'task' | 'question' | 'proposal', id, title, item, choices? }].
// `choices` — a question's options as buttons (askline.js askChoices).
export function archiveDecisions(conversation, { questions = new Map(), proposals = new Map(), tasksById = new Map() } = {}) {
  return openAiItems(conversation, { questions, proposals, tasksById }).map((decision) => (decision.kind === 'question'
    ? { ...decision, choices: askChoices(decision.item, tasksById) } : decision));
}

// What the AI waits on across all conversations («Ждут решения ИИ» in Задачи): the waiting v21 questions and proposals
// (maps by message, as feed.questions() / feed.proposals()), each once, oldest first; one on a closed or cancelled record
// is not waiting. → [{ kind: 'question' | 'proposal', id, title, item }].
export function aiDecisionsList(questions, proposals, tasksById = new Map()) {
  const found = new Map();
  const live = (item) => !item.task || !tasksById.has(item.task) || isOpen(tasksById.get(item.task));
  const add = (kind, map, title) => {
    for (const item of map.values()) if (!found.has(item.id) && fromV21(item.processor) && live(item)) found.set(item.id, { kind, id: item.id, title: title(item), item });
  };
  add('question', questions, (item) => item.text);
  add('proposal', proposals, (item) => tasksById.get(item.task)?.title ?? item.reason ?? '');
  return [...found.values()].sort((a, b) => String(a.item.ts).localeCompare(String(b.item.ts)));
}

// The acts of the sheet over the journal: `queue(entry)` writes one event. Each resolves to true, or to false after
// saying why (`notify`) — the sheet then keeps the item.
export function decisionActs({ queue, notify }) {
  const run = async (entries) => {
    try { for (const entry of entries) await queue(entry); return true; } catch (error) { notify(error.message); return false; }
  };
  return {
    // ✓ Оставить: confirm the record, or accept the proposal (as ✓ under the message does).
    keep: (decision) => run(decision.kind === 'proposal'
      ? acceptEvents({ id: decision.item.id, task: decision.item.task, change: decision.item.change })
      : [makeTaskChange(decision.id, { op: 'update', unconfirmed: false })]),
    // ✕ Отказаться: cancel the record, or `reject_proposal` on the proposal's first message.
    reject: (decision) => run(decision.kind === 'proposal'
      ? [makeCorrection(decision.item.messageIds[0], 'reject_proposal', { proposal: decision.item.id })]
      : [makeTaskChange(decision.id, { op: 'update', status: 'cancelled' })]),
    // A question's option (askline.js askChoices).
    answer: (decision, choice) => run(answerEvents(decision.item, choice)),
  };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const button = (className, text, onclick) => {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onclick;
  return node;
};

const KIND_LABEL = { task: 'ИИ предлагает задачу', question: 'ИИ спрашивает', proposal: 'ИИ предлагает в задачу' };

// `acts` — { keep(decision), reject(decision), answer(decision, choice) } resolving to true when done (decisionActs);
// `done()` — «В архив», `cancel()` — «Отмена», Esc, a tap outside. Both close the sheet first.
export function openArchiveSheet(decisions, { keep, reject, answer, done, cancel }) {
  const layer = element('div', 'recipient-sheet-layer archive-sheet-layer');
  const sheet = element('div', 'recipient-sheet archive-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', 'Перед архивом — решить');
  sheet.append(element('p', 'recipient-sheet-title', 'Перед архивом — решить'));
  const list = element('div', 'archive-sheet-list');
  sheet.append(list);
  const remove = () => { layer.remove(); document.removeEventListener('keydown', onKey); };
  const release = backStack?.opened(() => { remove(); cancel(); }); // the system back (Android): as «Отмена»
  const close = () => { remove(); release?.(); };
  const onKey = (event) => { if (event.key === 'Escape') { close(); cancel(); } };

  for (const decision of decisions) {
    const row = element('div', 'archive-sheet-item');
    row.dataset.kind = decision.kind;
    row.append(element('span', 'archive-sheet-kind', KIND_LABEL[decision.kind]), element('span', 'archive-sheet-title', decision.title));
    const buttons = element('div', 'archive-sheet-buttons');
    // One act at a time per row; a failed one unlocks it, a successful one takes the row out.
    const act = (run) => async () => {
      for (const control of row.querySelectorAll('button')) control.disabled = true;
      if (await run()) row.remove(); else for (const control of row.querySelectorAll('button')) control.disabled = false;
    };
    if (decision.kind === 'question') {
      for (const choice of decision.choices ?? []) buttons.append(button(`chip suggest${choice.kind === 'nothing' ? ' muted' : ''}`, choice.label, act(() => answer(decision, choice))));
    } else {
      buttons.append(button('chip suggest', '✓ Оставить', act(() => keep(decision))), button('chip suggest muted', '✕ Отказаться', act(() => reject(decision))));
    }
    buttons.append(button('chip suggest muted', 'Потом', () => row.remove()));
    row.append(buttons);
    list.append(row);
  }

  const footer = element('div', 'archive-sheet-footer');
  footer.append(button('chip suggest', 'В архив', () => { close(); done(); }), button('chip suggest muted', 'Отмена', () => { close(); cancel(); }));
  sheet.append(footer);
  layer.onclick = (event) => { if (event.target === layer) { close(); cancel(); } };
  document.addEventListener('keydown', onKey);
  layer.append(sheet);
  document.body.append(layer);
  sheet.querySelector('button')?.focus();
}
