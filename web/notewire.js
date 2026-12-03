// What the note window (notewindow.js) needs from the app: the directory and the chats as the feed sees them, the
// tags in use, the queue, and what happens once a note is saved.
import { openNoteWindow } from './notewindow.js';

// Tags of messages, the most used first.
export function usedTags(views) {
  const uses = new Map();
  for (const view of views) if (!view.deleted) for (const tag of view.tags ?? []) uses.set(tag, (uses.get(tag) ?? 0) + 1);
  return [...uses].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru')).map(([tag]) => tag);
}

// → open({ view, seed, onSaved }) — `view` null: a new note seeded with { text, tags, chat, task }; `onSaved()` after
// «Сохранить» (the input is cleared then). `goTo()` shows the list «Заметки».
export function createNoteOpener({ feed, composer, notify, goTo }) {
  const context = () => {
    const tasks = feed.tasks();
    return { keys: { get: (id) => feed.keyOf(id) }, tasks, tasksById: new Map(tasks.map((task) => [task.id, task])),
      conversations: feed.conversations(), people: feed.people(), counterparties: feed.counterparties() };
  };
  return ({ view = null, seed = {}, onSaved = () => {} } = {}) => openNoteWindow({
    view, seed, context, knownTags: usedTags(feed.views()), queueConfig: feed.queueConfig(), queue: composer.queue, notify,
    saved: () => {
      onSaved();
      if (view) return;
      if (feed.mode() === 'notes') feed.render({ top: true });
      else notify('Заметка сохранена', { label: 'Открыть', run: goTo });
    },
  });
}
