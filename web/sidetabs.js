// A task beside the list on a computer (owner, 2026-12-24, docs/plans/2026-12-24-desktop-task-tabs-prototype): «Подробности · Чаты ·
// Ход работы» under the title, each with its own input at the panel's bottom. «Чаты» opens on the chat with the newest message; a tap on
// another tile shows theirs, on the shown one — switches it off: the words become a note in that chat and in the task. The tab and
// the chat chosen are kept per task while the app is open. `newestParty` and `nextTalk` are pure, tested in node.

const tabs = new Map(); // task id → 'details' | 'chats' | 'log'
const talks = new Map(); // task id → { party, off }
const drafts = new Map(); // task id → words not sent to the chat

// Icons without words (owner, 2026-12-24: «всё, что можно без потери наглядности — иконками»); the name is the tooltip.
export const SIDE_TABS = [{ key: 'details', title: 'Подробности', icon: 'task' }, { key: 'chats', title: 'Чаты', icon: 'chat' }, { key: 'log', title: 'Ход работы', icon: 'history' }];
export const sideTab = (id) => tabs.get(id) ?? 'details';
export const setSideTab = (id, key) => { tabs.set(id, key); };
export const sideTalk = (id) => talks.get(id) ?? { party: null, off: false };

// The party whose chat has the newest message; `lastAt(party)` — the time of its last message (ISO), '' — none.
export function newestParty(parties, lastAt) {
  let best = null;
  let at = '';
  for (const party of parties) {
    const last = lastAt(party) ?? '';
    if (best === null || last > at) { best = party; at = last; }
  }
  return best;
}

// A tap on a tile: `shown` — the party whose chat is shown now. The same one — on or off; another — theirs, on.
export const nextTalk = (talk, party, shown) => (party === shown ? { party, off: !(talk.off && talk.party === party) } : { party, off: false });
export const chooseTalk = (id, party, shown) => { talks.set(id, nextTalk(sideTalk(id), party, shown)); };

import { icon } from './icons.js';

const element = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };

// The tabs. `counts` — { chats, log }: numbers beside the names, none when 0; `without` — tabs the app has not («Задачи»: no chats).
export function sideTabBar(id, counts, onChange, without = []) {
  const bar = element('div', 'side-tabs');
  bar.setAttribute('role', 'tablist');
  const open = sideTab(id);
  for (const { key, title, icon: name } of SIDE_TABS.filter((item) => !without.includes(item.key))) {
    const tab = element('button', 'side-tab');
    tab.type = 'button';
    tab.title = title;
    tab.setAttribute('aria-label', counts[key] ? `${title}: ${counts[key]}` : title);
    tab.append(icon(name, 'ui-icon'));
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(key === open));
    if (counts[key]) tab.append(element('small', 'side-tab-count', String(counts[key])));
    tab.onclick = () => { if (key === open) return; setSideTab(id, key); onChange(key); };
    bar.append(tab);
  }
  return bar;
}

// The input of «Чаты»: to the person shown, or a note into their chat when the tile is off. `send(text)` → whether it is saved.
export function sideChatInput(task, { off, name, channel }, send) {
  const box = element('div', 'side-input');
  const input = Object.assign(element('textarea', 'side-input-text'), { rows: 1, maxLength: 4000, value: drafts.get(task.id) ?? '',
    placeholder: off ? `Заметка в чате · ${name}` : `→ ${name}${channel ? ` · ${channel}` : ''}` });
  input.setAttribute('aria-label', input.placeholder);
  const go = element('button', 'side-input-send');
  go.type = 'button';
  go.title = off ? 'Записать заметку' : 'Отправить';
  go.setAttribute('aria-label', go.title);
  go.append(icon(off ? 'note' : 'forward', 'ui-icon'));
  let busy = false;
  const fit = () => { input.style.height = 'auto'; if (input.isConnected) input.style.height = `${Math.min(input.scrollHeight + 2, 160)}px`; };
  const submit = async () => {
    const text = input.value.trim();
    if (!text || busy) return;
    busy = true;
    const ok = await send(text);
    busy = false;
    if (ok && input.value.trim() === text) { input.value = ''; drafts.delete(task.id); fit(); }
  };
  input.oninput = () => { if (input.value.trim()) drafts.set(task.id, input.value); else drafts.delete(task.id); fit(); };
  input.onkeydown = (event) => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); void submit(); } };
  go.onclick = () => void submit();
  box.append(input, go);
  queueMicrotask(fit);
  return box;
}
