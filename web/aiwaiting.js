// «Ждут решения ИИ» — the section above the «Неподтверждённые» list in Задачи (design 2026-11-25): the AI's waiting
// questions (askLine, with options and «Своими словами…») and update proposals (✓ Оставить / ✕ Отказаться), each with
// «→ беседа». An answer here is an ordinary correction: it settles the item and does not requeue the conversation.
import { askLine } from './askline.js';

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

// `decisions` — aiDecisionsList; `acts` — decisionActs ({ keep, reject, answer }); `keyOf(messageId)` — the
// conversation of a message; `open(key)` — opens it; `tasksById` — for the options of a question.
export function aiWaitingNodes({ decisions, acts, keyOf, open, tasksById }) {
  if (!decisions.length) return [];
  const nodes = [element('div', 'task-section ai-waiting-head', `Ждут решения ИИ · ${decisions.length}`)];
  for (const decision of decisions) {
    const row = element('div', 'ai-waiting-item');
    row.dataset.kind = decision.kind;
    const key = keyOf(decision.item.messageIds?.[0]);
    if (decision.kind === 'question') {
      row.append(askLine({ question: decision.item, tasksById, answer: (question, choice) => acts.answer(decision, choice) }));
    } else {
      const lock = (value) => { for (const control of row.querySelectorAll('button')) control.disabled = value; };
      const run = (act) => async () => { lock(true); if (!await act(decision)) lock(false); };
      row.append(element('span', 'ai-waiting-text', `ИИ предлагает в задачу: «${decision.title}»`));
      if (decision.item.reason) row.append(element('span', 'ai-waiting-reason', decision.item.reason));
      const buttons = element('div', 'archive-sheet-buttons');
      buttons.append(button('chip suggest', '✓ Оставить', run(acts.keep)), button('chip suggest muted', '✕ Отказаться', run(acts.reject)));
      row.append(buttons);
    }
    if (key) row.append(button('chip suggest muted ai-waiting-open', '→ беседа', () => open(key)));
    nodes.push(row);
  }
  return nodes;
}
