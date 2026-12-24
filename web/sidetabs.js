// The conversation of a task on a computer (owner, 2026-12-24): under the cut (taskcut.js) the chat with the newest message; a tap on
// another tile shows theirs, on the shown one — switches it off: the words become a note in that chat and in the task. The chat chosen
// is kept per task while the app is open; the input of the chat with the three over it. `newestParty` and `nextTalk` are pure, tested in node.

const talks = new Map(); // task id → { party, off }
const drafts = new Map(); // task id → words not sent to the chat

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
import { writeButtons, writeActions } from './quickwrite.js';
import { isOpen } from './taskfold.js';
import { popMenu } from './popmenu.js';

const element = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };

// The input of «Чаты»: to the person shown, or a note into their chat when the tile is off. `send(text)` → whether it is saved.
// `writer` — a subtask, a comment, work (quickwrite.js taskWriter): its icons over the field once there are words, and the same three by
// a long press on «Отправить» (owner, 2026-12-24); `onFocus()` — the field is taken (the cut folds up).
export function sideChatInput(task, { off, name, channel }, send, { writer = null, onFocus = null } = {}) {
  const box = element('div', 'side-input side-chat-input');
  const field = element('div', 'side-input-row');
  const input = Object.assign(element('textarea', 'side-input-text'), { rows: 1, maxLength: 4000, value: drafts.get(task.id) ?? '',
    placeholder: off ? `Заметка в чате · ${name}` : `→ ${name}${channel ? ` · ${channel}` : ''}` });
  input.setAttribute('aria-label', input.placeholder);
  const go = element('button', 'side-input-send');
  go.type = 'button';
  go.title = off ? 'Записать заметку' : 'Отправить';
  go.setAttribute('aria-label', go.title);
  go.append(icon(off ? 'note' : 'forward', 'ui-icon'));
  let busy = false;
  const fit = () => { input.style.height = 'auto'; if (input.isConnected) input.style.height = `${Math.min(input.scrollHeight + 2, 160)}px`; if (icons) icons.hidden = !input.value.trim(); };
  const as = async (id) => {
    const text = input.value.trim();
    if (!text || busy || !writer) return;
    busy = true;
    const ok = await writer[id](task, text);
    busy = false;
    if (ok && input.value.trim() === text) { input.value = ''; drafts.delete(task.id); fit(); }
  };
  const icons = writer && isOpen(task) ? writeButtons(task, (id) => void as(id)) : null;
  if (icons) { icons.classList.add('side-input-icons'); icons.hidden = true; }
  const submit = async () => {
    const text = input.value.trim();
    if (!text || busy) return;
    busy = true;
    const ok = await send(text);
    busy = false;
    if (ok && input.value.trim() === text) { input.value = ''; drafts.delete(task.id); fit(); }
  };
  input.oninput = () => { if (input.value.trim()) drafts.set(task.id, input.value); else drafts.delete(task.id); fit(); onFocus?.(); };
  input.onfocus = () => onFocus?.();
  input.onkeydown = (event) => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); void submit(); } };
  // A long press on «Отправить»: the three as a menu.
  let held = null;
  let longPressed = false;
  go.onpointerdown = () => { longPressed = false; if (!icons) return; held = setTimeout(() => { longPressed = true; popMenu(go, writeActions(task).map((action) => ({ icon: action.icon, label: action.label, run: () => void as(action.id) }))); }, 450); };
  go.onpointerup = go.onpointerleave = () => clearTimeout(held);
  go.onclick = () => { if (longPressed) { longPressed = false; return; } void submit(); };
  field.append(input, go);
  box.append(...(icons ? [icons] : []), field);
  queueMicrotask(fit);
  return box;
}
