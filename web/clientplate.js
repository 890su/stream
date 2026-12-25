// The client's tile of a task in the tasks app (design docs/plans/2026-12-25-tasks-app-manager-design.md, stage 2): over «Ход работы» the
// switch «Владелец · Клиент», and with the client chosen — the client's correspondence with the owner in the task's window (`task.client`,
// src/share/clientindex.ts) instead of the task's records. The input then answers the client through the owner's channel (composer.js);
// a note stays a comment of the task. Which task shows the client is kept while the app is open.
import { accountTitle } from './tgbubble.js';
import { partyName } from './parties.js';

const shown = new Set(); // ids of tasks showing their client
export const setClientMode = (id, on) => { if (on) shown.add(id); else shown.delete(id); };
export const clientMode = (task) => Boolean(task?.client) && shown.has(task.id);
// The owner's channel as people know it.
export function channelName(connector) {
  if (!connector) return '';
  if (connector.startsWith('telegram_')) return accountTitle(connector.slice('telegram_'.length));
  return accountTitle(connector);
}

const element = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };

// «Владелец · Клиент: Иван · Telegram BY»; null — the task has no client for this person.
export function clientTabs(task, redraw) {
  if (!task.client) return null;
  const row = element('div', 'chips client-tabs');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Чья переписка');
  const channel = channelName(task.client.channel);
  for (const [on, title] of [[false, 'Владелец'], [true, `Клиент: ${task.client.title}${channel ? ` · ${channel}` : ''}`]]) {
    const pressed = clientMode(task) === on;
    const chip = element('button', `chip ${pressed ? 'on' : 'suggest'}`, title);
    chip.type = 'button';
    chip.setAttribute('aria-pressed', String(pressed));
    chip.onclick = () => { setClientMode(task.id, on); redraw(); };
    row.append(chip);
  }
  return row;
}

const time = (ts) => new Date(ts).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
// The client's messages: the client on the left, the owner and the people of the app on the right, a file in words; why one cannot answer.
export function clientNodes(task) {
  const list = element('div', 'details-talk client-talk');
  for (const item of task.client.messages) {
    const mine = item.from !== 'client';
    const bubble = element('div', `client-message${mine ? ' out' : ''}`);
    const who = item.from === 'client' ? task.client.title : item.from === 'me' ? 'Вы' : item.from === 'keeper' ? partyName(`user:${task.given?.keeper}`) : partyName(item.from);
    bubble.append(element('span', 'client-who', `${who} · ${time(item.ts)}`));
    if (item.text) bubble.append(element('span', 'client-text', item.text));
    if (item.media_note) bubble.append(element('span', 'client-media', item.media_note));
    list.append(bubble);
  }
  if (!task.client.messages.length) list.append(element('p', 'feed-empty', 'Сообщений клиента пока нет.'));
  const nodes = [list];
  if (!task.client.can_reply) nodes.push(element('p', 'details-meta client-why', task.client.why ?? 'Ответить клиенту отсюда нельзя'));
  return nodes;
}
