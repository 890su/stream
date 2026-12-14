// Resolves forwarding tasks and recipient channels, then queues a source-traceable copy without changing the draft.
import { chatOf } from './projection.js';
import { conversationTask, replyChats } from './peoplerow.js';
import { conversationParty } from './cardtalk.js';
import { participants } from './participants.js';
import { contactList } from './contactspanel.js';
import { numberAccounts } from './contactacts.js';
import { chatOwners, jobsOf } from './contactlinks.js';
import { routesFor } from './channelpicker.js';
import { isMail, phoneAnswerable } from './outbound.js';
import { mailChat } from './emailtargets.js';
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

// Index raw histories once. A contact may have multiple Telegram accounts, phones or sender mailboxes.
function directory(ctx) {
  const { people, conversations, boxes = [], known = [] } = ctx;
  const owners = chatOwners(people);
  const groups = new Map();
  for (const chat of conversations) {
    const owner = !chat.group && owners.get(chat.key);
    if (!owner) continue;
    if (!groups.has(owner)) groups.set(owner, []);
    groups.get(owner).push(chat);
  }
  const channels = (person, chat) => {
    const parts = person ? groups.get(person) ?? [] : chat ? [chat] : [];
    const views = parts.flatMap((c) => c.views).sort((a, b) => a.event.ts.localeCompare(b.event.ts));
    const routes = routesFor({ views, person }, people, known, boxes);
    if (!person && chat?.key.startsWith('tel:') && !owners.has(chat.key)) {
      const number = chat.key.slice(4);
      for (const account of numberAccounts(number)) {
        const route = { key: account + '|' + number, account, chat_id: number, title: chat.title, group: false };
        if (phoneAnswerable(route)) routes.push(route);
      }
    }
    return routes;
  };
  return { channels, owners };
}

export function forwardingContacts(query, ctx, sourceKey) {
  if (!query.trim()) return [];
  const { people, conversations, counterparties = [] } = ctx;
  const { channels } = directory(ctx);
  const index = new Map(people.map((p) => [p.id, p]));
  const chats = new Map(conversations.map((c) => [c.key, c]));
  return contactList(people, conversations, query, counterparties).map((item) => ({
    ...item, chats: uniqueChats(channels(index.get(item.id), chats.get(item.key)), sourceKey),
  }));
}

export function forwardGroups(sources, task, ctx, query = '') {
  const { people, conversations, counterparties, boxes } = ctx;
  const { channels, owners } = directory(ctx);
  const seen = new Set(sources.map((v) => chatOf(v.event)?.key));
  const result = [];
  const add = (title, chats) => {
    const fresh = chats.filter((chat) => {
      if (seen.has(chat.key) || !phoneAnswerable(chat) || (isMail(chat.account) && !boxes.some((b) => b.key === chat.account))) return false;
      seen.add(chat.key);
      return true;
    });
    if (fresh.length) result.push({ title, chats: fresh });
  };
  const relevant = new Set([task?.counterparty].filter(Boolean));
  if (!query) {
    const ids = new Set(sources.map((view) => view.id));
    const chats = conversations.filter((c) => !c.group && c.views.some((v) => ids.has(v.id)));
    const ownersOfSelection = new Set(chats.map((c) => owners.get(c.key) ?? c));
    if (chats.length && ownersOfSelection.size === 1) {
      const person = owners.get(chats[0].key);
      add('Тот же собеседник · ' + (person?.name ?? chats[0].title), channels(person, chats[0]));
      for (const role of person?.roles ?? []) relevant.add(role.counterparty);
      for (const job of person ? jobsOf(person) : []) {
        const companies = counterparties.filter((c) => c.title.trim().toLowerCase() === job.name?.trim().toLowerCase());
        if (companies.length === 1) relevant.add(companies[0].id);
      }
    }
  }
  for (const company of counterparties) {
    if (['deleted', 'archived'].includes(company.status)) continue;
    if (query ? ![company.title, ...(company.emails ?? [])].join(' ').toLowerCase().includes(query.toLowerCase()) : !relevant.has(company.id)) continue;
    const direct = (company.emails ?? []).flatMap((address) => boxes.map((b) => mailChat({ address }, b.key, company.title)));
    const members = people.filter((p) => p.status !== 'deleted' && p.roles?.some((role) => role.counterparty === company.id));
    add('Контрагент · ' + company.title, [...direct, ...members.flatMap((p) => channels(p).map((r) => ({ ...r, title: p.name })))]);
  }
  if (!query && task) add('Другие чаты задачи · ' + task.title, neighboringChats(sources[0], task, conversations));
  return result;
}

export async function forwardBatch(views, sent, send) {
  for (const view of views) {
    if (sent.has(view.id)) continue;
    if (!await send(view)) return false;
    sent.add(view.id);
  }
  return true;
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
