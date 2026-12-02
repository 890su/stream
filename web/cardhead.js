// The decisions of a conversation's head (docs/plans/2026-11-21-workspace-redesign-design.md): the AI's waiting questions
// (v21 `ask`, askline.js) — «❓ …» with its options and «Своими словами…» — and its unconfirmed task («ИИ: «…»» with ✓ ✕
// and why). The conversation's confirmed tasks have a line of their own (chattasks.js).
import { askLine } from './askline.js';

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

// Why the AI made it: the reason of its first change (the AI log), else its note.
export const reasonOf = (task) => task.history?.find((entry) => entry.change?.reason)?.change.reason ?? task.note ?? '';

// `topic` — topicOf(conversation), or null (my own notes «Я»: only the questions); `on`: { openTask(id), confirm(task),
// reject(task), answer(question, choice) }; `questions` — conversationQuestions (askline.js), the newest first;
// `tasksById` — for the options that name a record.
export function topicLine({ topic, on, questions = [], tasksById = new Map() }) {
  const box = element('div', 'card-topic-line');
  for (const question of questions) box.append(askLine({ question, tasksById, answer: on.answer }));
  const offers = (topic?.tasks ?? []).filter((task) => task.unconfirmed);
  if (!offers.length) return box;
  const chips = element('div', 'card-topic-chips');
  const reasons = [];
  for (const task of offers) {
    const offer = element('span', 'card-topic-offer');
    offer.append(button('card-topic-offer-title', `ИИ: «${task.title}»`, () => on.openTask(task.id), `Задача от ИИ: ${task.title}`),
      button('chip suggest card-topic-yes', '✓', () => on.confirm(task), `Подтвердить задачу «${task.title}»`),
      button('chip suggest muted card-topic-no', '✕', () => on.reject(task), `Отклонить задачу «${task.title}»`));
    chips.append(offer);
    const reason = reasonOf(task);
    if (reason && !reasons.length) reasons.push(reason);
  }
  box.append(chips);
  if (reasons.length) box.append(element('span', 'card-topic-reason', `Почему: ${reasons[0]}`));
  return box;
}
