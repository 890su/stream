// What the right panel shows by what is chosen in the centre (owner, 2026-12-06; docs/plans/2026-12-06-context-panel-plan.md;
// 2026-12-30 — docs/plans/2026-12-30-chat-section-design.md): a task list — the day plan, an open task — its card, an open chat
// with a selected task (chattask.js) — that task, without one — its contact, the chat list with no chat open — the latest
// contacts, a chosen note (wide) — its editing, else a hint. A contact, counterparty or message card stands over this base
// until back or a press outside the panel.

// `mode` — the centre's view (feed.js: home, conversations, tasks, now, notes, feed); `task` / `conversation` / `note` —
// what is open there; `chatTask` — the open chat's selected task; `wide` — the three columns, where a note is edited in the
// panel instead of its window.
export function contextOf({ mode, task = null, conversation = null, chatTask = null, note = null, wide = false }) {
  if (task) return { kind: 'task', id: task };
  if (mode === 'notes') return note && wide ? { kind: 'note', id: note } : { kind: 'hint', id: 'notes' };
  if (mode === 'tasks' || mode === 'now') return { kind: 'planner', id: 'plan' };
  if (mode === 'conversations' && conversation) return chatTask ? { kind: 'task', id: chatTask, chat: conversation } : { kind: 'conversation', id: conversation };
  if (mode === 'home' || mode === 'conversations') return { kind: 'contacts', id: 'recent' };
  return { kind: 'hint', id: 'feed' };
}

export const HEADINGS = { task: 'Задача', planner: 'План', conversation: 'Чат', note: 'Заметка', contacts: 'Контакты' };
export const HINT_HEADINGS = { notes: 'Заметки', feed: 'Подробности' };

export const HINTS = {
  notes: 'Выберите заметку — здесь откроется её правка: текст, метки, связи и напоминание.',
  feed: 'Откройте чат или задачу — здесь появится то, что к ним относится.',
};

// Two bases are the same view: a redraw of the same chat or note keeps what is typed in it.
export const sameContext = (a, b) => Boolean(a && b && a.kind === b.kind && a.id === b.id);

export function hintNode(id, { onNewNote = null } = {}) {
  const box = document.createElement('div');
  box.className = 'details-empty context-hint';
  const text = document.createElement('p');
  text.textContent = HINTS[id] ?? HINTS.feed;
  box.append(text);
  if (id === 'notes' && onNewNote) {
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'chip suggest';
    add.textContent = '+ Новая заметка';
    add.onclick = onNewNote;
    box.append(add);
  }
  return box;
}
