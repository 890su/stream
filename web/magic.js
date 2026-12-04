// Preserves conversation action definitions and routes the AI control to the text editor panel.
import { setupAIEditor } from './aieditor.js';
// ✨ at the right of the tags row (docs/plans/2026-11-21-workspace-redesign-design.md): requests to the AI about
// what is open. «Создать задачу» (the topic switch on) and «Завершить задачу» (the «Готово» mark) work without AI;
// «Разобрать заново» triages the open conversation again (2026-11-23); «Подсказать ответ» and «Перевести» (2026-11-30,
// src/tasks/draft.ts) send the conversation and what is typed, the text that comes back replaces the input — in an
// open conversation or a task card. magicItems is pure; setupMagic draws the menu.

// `topic` — topicOf(conversation) (topic.js), or { state: 'task', tasks: [task] } for an open task; null — nothing open.
// `conversation` — an open conversation (not a task card): «Разобрать заново» sends its last session to the AI again.
// `talk` — there is a conversation to write in (an open conversation or a task card): «Подсказать ответ», «Перевести».
export function magicItems({ topic, conversation = false, talk = false }) {
  const real = topic?.tasks?.find((task) => !task.unconfirmed) ?? null;
  return [
    { id: 'create', title: 'Создать задачу', icon: 'task', enabled: Boolean(topic) && topic.state !== 'task' },
    { id: 'finish', title: 'Завершить задачу', icon: '✓', enabled: Boolean(real), task: real },
    { id: 'again', title: 'Разобрать заново', icon: 'sparkle', enabled: Boolean(conversation) },
    { id: 'suggest', title: 'Подсказать ответ', icon: 'chat', enabled: Boolean(talk) },
    { id: 'translate', title: 'Перевести', icon: 'globe', enabled: Boolean(talk) },
  ];
}

// `topic()` — as above; `conversation()` — whether a conversation is open; `talk()` — whether there is one to write in;
// `on`: { create(), finish(task), again(), draft('reply' | 'translate') }.
export function setupMagic(options) {
  return setupAIEditor({ ...options, contextActions: () => magicItems({ topic: options.topic(), conversation: options.conversation(), talk: options.talk() })
    .filter((item) => item.enabled && ['create', 'finish', 'again'].includes(item.id))
    .map((item) => ({ title: item.title, run: () => options.on[item.id](item.task) })) });
}
