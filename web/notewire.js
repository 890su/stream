// What the note window (notewindow.js) needs from the app: the directory and the chats as the feed sees them, the
// tags in use, the queue, and what happens once a note is saved.
import { openNoteWindow } from './notewindow.js';

// Tags of messages, the most used first.
export function usedTags(views) {
  const uses = new Map();
  for (const view of views) if (!view.deleted) for (const tag of view.tags ?? []) uses.set(tag, (uses.get(tag) ?? 0) + 1);
  return [...uses].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru')).map(([tag]) => tag);
}

// What a note opened from the input starts with: the typed words and tags, linked to the open task card, else to the
// open chat («Я» is not a chat; a task's own thread is its task).
export function inputSeed({ text = '', tags = [], openTask = null, conversation = null } = {}) {
  const thread = conversation?.startsWith('task:') ? conversation.slice(5) : null;
  const task = openTask ?? thread;
  const chat = !task && conversation && conversation !== 'me' ? conversation : null;
  return { text, tags, task, chat };
}

// → open({ view, seed, onSaved }) — `view` null: a new note seeded with { text, tags, chat, task }; `onSaved()` after
// «Сохранить» (the input is cleared then). `goTo()` shows the list «Заметки».
export function createNoteOpener({ feed, composer, notify, goTo }) {
  const context = () => {
    const tasks = feed.tasks();
    return { keys: { get: (id) => feed.keyOf(id) }, tasks, tasksById: new Map(tasks.map((task) => [task.id, task])),
      conversations: feed.conversations(), people: feed.people(), counterparties: feed.counterparties() };
  };
  // `host` / `onClose` — the right panel of a wide screen edits the note in place (notewindow.js).
  return ({ view = null, seed = {}, onSaved = () => {}, host = null, onClose } = {}) => openNoteWindow({
    view, seed, context, host, onClose, knownTags: usedTags(feed.views()), queueConfig: feed.queueConfig(), queue: composer.queue, notify,
    saved: () => {
      onSaved();
      if (view) return;
      if (feed.mode() === 'notes') feed.render({ top: true });
      else notify('Заметка сохранена', { label: 'Открыть', run: goTo });
    },
  });
}
