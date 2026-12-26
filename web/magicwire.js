// ✨ in the tags row (magic.js) wired to the app: about the open task card, else the open conversation. «Подсказать ответ» and
// «Перевести» send the conversation's messages (in a task card the task's) and what is typed (src/tasks/draft.ts); «Разобрать заново»
// sends the last session to the triage again (src/tasks/retriage.ts). `details` and `chatView` are read when used: they are set up later.
import { setupMagic } from './magic.js';
import { topicOf } from './topic.js';
import { getSetting } from './db.js';

const post = async (path, body) => fetch(path, { method: 'POST', body: JSON.stringify(body),
  headers: { Authorization: `Bearer ${await getSetting('ownerToken')}`, 'Content-Type': 'application/json' } });

export function setupMagicWire({ button, feed, composer, config, quick, details, chatView, notify }) {
  const openTask = () => (details()?.taskOpen() ? feed.task(details().current()?.id ?? '') ?? null : null);
  // What ✨ sends as the conversation: the open conversation's messages, or in a task card the task's messages.
  const magicTalk = () => {
    const open = openTask();
    if (open) return [...(open.messages ?? [])];
    const conversation = feed.mode() === 'conversations' ? feed.conversation() : null;
    return conversation && conversation.key !== 'me' ? conversation.views.filter((view) => !view.pending).map((view) => view.id) : [];
  };
  setupMagic({ button, composer, config,
    topic: () => {
      const open = openTask();
      if (open) return { state: open.unconfirmed ? 'unconfirmed' : 'task', tasks: [open] };
      const conversation = feed.mode() === 'conversations' ? feed.conversation() : null;
      return conversation ? topicOf(conversation) : null;
    },
    conversation: () => !details()?.taskOpen() && feed.mode() === 'conversations' && Boolean(feed.conversation()),
    talk: () => Boolean(magicTalk().length),
    on: {
      request: async (mode, options, draft) => {
        const response = await post('/api/ai/draft', { mode, options, draft, ids: magicTalk() });
        const body = await response.json(); if (!response.ok) throw new Error(body.error ?? 'ИИ не ответил'); return body.text;
      },
      // «Подсказать ответ» / «Перевести»: the conversation and what is typed; the answer replaces it.
      draft: async (mode) => {
        const typed = composer.typed();
        if (mode === 'translate' && !typed.trim()) { notify('Напишите текст во вводе — переведу его'); return; }
        notify(mode === 'reply' ? 'ИИ пишет ответ…' : 'ИИ переводит…');
        try {
          const response = await post('/api/ai/draft', { mode, ids: magicTalk(), draft: typed });
          const body = await response.json().catch(() => ({}));
          if (!response.ok) { notify(body.error ?? `ИИ не ответил (${response.status})`); return; }
          if (composer.typed() !== typed) { notify('Текст во вводе изменился — ответ ИИ не подставлен'); return; }
          composer.replaceText(body.text);
          notify(typed.trim() ? 'Текст заменён ответом ИИ' : 'Ответ ИИ во вводе', { label: 'Вернуть', run: () => composer.replaceText(typed) });
        } catch (error) { notify(error.message); }
      },
      // «Разобрать заново»: the last session goes to the AI again, replacing its old decisions.
      again: async () => {
        const ids = (feed.conversation()?.views ?? []).filter((view) => !view.pending).map((view) => view.id);
        if (!ids.length) return;
        notify('Разбираю чат заново…');
        try {
          const response = await post('/api/triage/again', { ids });
          const body = await response.json().catch(() => ({}));
          if (!response.ok) { notify(body.error ?? `Не удалось разобрать заново (${response.status})`); return; }
          const replaced = (body.tasks ?? 0) + (body.proposals ?? 0);
          notify(`Разобрано заново: ${body.messages} сообщ.${replaced ? ` · заменено решений ИИ: ${replaced}` : ''}`);
          await feed.render();
        } catch (error) { notify(error.message); }
      },
      create: () => {
        const open = openTask();
        if (open?.unconfirmed) quick.act(open, { unconfirmed: false }, `Задача подтверждена: «${open.title}»`); else chatView()?.makeTask();
      },
      finish: (task) => quick.done(task),
    } });
}
