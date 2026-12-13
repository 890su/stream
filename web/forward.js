// Resolves forwarding tasks and recipient channels, then queues a source-traceable copy without changing the draft.
import { chatOf } from './projection.js';
import { conversationTask, replyChats } from './peoplerow.js';
import { conversationParty } from './cardtalk.js';
import { participants } from './participants.js';
import { contactList } from './contactspanel.js';
import { reachOptions } from './contactacts.js';
import { sendToChats } from './outsend.js';
import { makeTaskChange } from './shared.js';

export function forwardingTasks(view, tasks, conversations, preferred = null) {
  const direct = tasks.filter((task) => !task.trashed && task.messages?.includes(view.id));
  const conversation = conversations.find((item) => item.views.some((each) => each.id === view.id));
  const fallback = conversationTask(conversation);
  const found = direct.length ? direct : fallback && !fallback.trashed ? [fallback] : [];
  return [...found].sort((a, b) => Number(b.id === preferred) - Number(a.id === preferred)
    || String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')) || a.id.localeCompare(b.id));
}

const uniqueChats = (chats, sourceKey) => [...new Map(chats.filter((chat) => chat.key !== sourceKey).map((chat) => [chat.key, chat])).values()];

export function neighboringChats(view, task, conversations) {
  if (!task) return [];
  const ids = new Set(task.messages ?? []);
  const parties = new Set(participants(task).map((item) => item.party));
  return uniqueChats(conversations.filter((item) => item.views.some((each) => ids.has(each.id)) || parties.has(conversationParty(item)))
    .flatMap(replyChats), chatOf(view.event)?.key)
    .sort((a, b) => String(b.last ?? '').localeCompare(String(a.last ?? '')) || a.key.localeCompare(b.key));
}

// Reuse the directory's complete matching, including correspondents without an address-book record.
export function forwardingContacts(query, { people, conversations, counterparties = [] }, sourceKey) {
  if (!query.trim()) return [];
  return contactList(people, conversations, query, counterparties).map((item) => {
    const person = people.find((each) => each.id === item.id);
    const reach = person ? reachOptions(person, conversations, counterparties, people) : null;
    const known = reach ? reach.conversations : conversations.filter((each) => each.key === item.key);
    const chats = uniqueChats([...known.flatMap(replyChats), ...(reach?.numbers.flatMap((number) => number.chats) ?? [])], sourceKey);
    return { ...item, chats };
  });
}

export function forwardingProblem(view) {
  if (view.deleted) return 'Сообщение удалено';
  if (view.event.kind === 'system') return 'Системное сообщение нельзя переслать';
  if (view.event.payload.media?.length) return 'Пересылка вложений пока недоступна. Сообщение не будет отправлено без вложений.';
  if (!(view.text || view.event.payload.url || '').trim()) return 'У сообщения нет текста для пересылки';
  return null;
}

export async function forwardMessage(view, chat, { taskId = null, config, recipients, queue, notify }) {
  const blocked = forwardingProblem(view);
  if (blocked) { notify(blocked); return false; }
  const entries = await sendToChats([chat], {
    text: (view.text || view.event.payload.url).trim(), richText: view.richText ?? undefined, files: 0, tags: [], config, recipients, notify,
    queue: async (entry) => { entry.event.payload.ref = { type: 'event', id: view.id }; await queue(entry); },
  });
  if (!entries.length) return false;
  if (taskId) {
    try { await queue(makeTaskChange(taskId, { op: 'update', add: [...new Set([view.id, ...entries.map((entry) => entry.event.id)])] })); }
    catch (error) { notify(`Сообщение уже в очереди отправки, но связь с задачей не сохранена. ${error.message}`); return true; }
  }
  notify('Пересланное сообщение в очереди отправки');
  return true;
}
