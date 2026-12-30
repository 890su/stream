// The search field and its results (owner, 2026-12-30; CONCEPT.md §5 «Search»). 🔍 turns its row — the top bar, or an
// open chat's head — into a field; the row's other buttons step aside until × or Esc; `Ctrl+K` and `/` open it too.
// The results take the centre (#search-results) in groups (search.js): the section in front first, five rows each and
// «Ещё N». Stream also asks the server for messages and notes of the whole journal (/api/search); the tasks app does not.
// A tap closes the search and opens what was found: a message in its chat at its place (older pages load down to it).
import { searchAll, SHOWN } from './search.js';
import { element, button } from './dom.js';
import { icon } from './icons.js';
import { getSetting } from './db.js';
import { signsInByLink } from './features.js';

const DAY = 86_400_000;
function when(ts) {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  if (now - date < 300 * DAY && date.getFullYear() === now.getFullYear()) return date.toLocaleDateString('ru', { day: 'numeric', month: 'short' });
  return date.toLocaleDateString('ru', { day: 'numeric', month: 'short', year: 'numeric' });
}

// `go(mode, key)` — the app's view switch; `open` — { task(id), person(id), project(id), note(view) }.
export function setupSearch({ feed, go, open, notify = () => {} }) {
  const results = document.querySelector('#search-results');
  const scroller = document.querySelector('#messages');
  const remoteOn = !signsInByLink(); // the tasks app searches its own device only
  let row = null; // the field's row while open
  let host = null;
  let text = '';
  let remote = null; // { text, hits } — the server's answer to `text`
  let state = 'idle'; // idle | asking | offline
  let more = new Set(); // groups shown whole
  let scrollTop = 0;
  let timer = 0;
  let asking = null;

  const groups = () => {
    const keys = { get: (id) => feed.keyOf(id) };
    return searchAll({ text, mode: feed.mode(), views: feed.views(), keyOf: keys.get, chats: feed.chatList(), chatOf: (key) => feed.chatByKey(key),
      people: feed.people(), conversations: feed.conversations(), counterparties: feed.counterparties(), tasks: feed.tasks(), projects: feed.projects(),
      remote: remote?.text === text ? remote.hits : null });
  };

  function line(item) {
    const node = button(`search-row search-${item.type}${item.done ? ' done' : ''}`, undefined, () => choose(item));
    const top = element('span', 'search-row-top');
    const name = item.type === 'note' ? 'Заметка' : item.title;
    top.append(element('span', 'search-row-title', name));
    if (item.type === 'project') top.append(element('span', 'search-row-kind', 'проект'));
    if (item.ts && item.type !== 'chat') top.append(element('span', 'search-row-when', when(item.ts)));
    node.append(top);
    const sub = item.type === 'message' || item.type === 'note' ? item.text : item.sub;
    if (sub) node.append(element('span', 'search-row-sub', sub));
    return node;
  }

  function draw() {
    if (!row) return;
    const found = groups();
    const nodes = [];
    if (state === 'offline') nodes.push(element('p', 'search-state', 'Без связи — только загруженное на устройстве'));
    for (const group of found) {
      const box = element('section', 'search-group');
      box.append(element('h2', 'search-group-title', `${group.title} · ${group.rows.length}`));
      const whole = more.has(group.id);
      for (const item of whole ? group.rows : group.rows.slice(0, SHOWN)) box.append(line(item));
      if (!whole && group.rows.length > SHOWN) box.append(button('link-button search-more', `Ещё ${group.rows.length - SHOWN}`, () => { more.add(group.id); draw(); }));
      nodes.push(box);
    }
    if (text.trim() && !found.length) nodes.push(element('p', 'search-state', state === 'asking' ? 'Ищем…' : 'Ничего не найдено'));
    if (!text.trim()) nodes.push(element('p', 'search-state', 'Чаты и сообщения, контакты, задачи и заметки'));
    results.replaceChildren(...nodes);
  }

  async function ask(wanted) {
    if (!remoteOn || !wanted.trim()) return;
    asking?.abort();
    const controller = new AbortController();
    asking = controller;
    state = 'asking';
    try {
      const token = await getSetting('ownerToken');
      if (!navigator.onLine || !token) throw new Error('offline');
      const response = await fetch(`/api/search?q=${encodeURIComponent(wanted)}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw new Error('offline');
      const body = await response.json();
      if (wanted !== text) return;
      remote = { text: wanted, hits: body.hits ?? [] };
      state = 'idle';
    } catch (error) {
      if (controller.signal.aborted) return;
      state = 'offline';
    } finally { if (asking === controller) asking = null; }
    draw();
  }

  function typed(value) {
    text = value;
    more = new Set();
    draw();
    clearTimeout(timer);
    timer = setTimeout(() => ask(text), 250);
  }

  let where = ''; // the section and chat the search was opened in
  const place = () => `${feed.mode()}|${feed.conversationKey() ?? ''}`;
  function openIn(target) {
    if (row) { row.querySelector('input').focus(); return; }
    host = target;
    where = place();
    scrollTop = scroller.scrollTop;
    row = element('div', 'search-row-field');
    row.setAttribute('role', 'search');
    const input = Object.assign(element('input', 'search-input'), { type: 'search', placeholder: 'Поиск', enterKeyHint: 'search', value: text });
    input.setAttribute('aria-label', 'Поиск по чатам, контактам, задачам и заметкам');
    input.oninput = () => typed(input.value);
    input.onkeydown = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
      if (event.key === 'Enter') { event.preventDefault(); results.querySelector('.search-row')?.click(); }
    };
    const shut = button('icon-button search-close', undefined, () => close(), 'Закрыть поиск');
    shut.append(icon('cross'));
    row.append(icon('search', 'search-glass'), input, shut);
    host.append(row);
    host.classList.add('searching');
    document.body.classList.add('search-on');
    results.hidden = false;
    draw();
    input.focus();
    input.select();
    if (text.trim()) ask(text);
  }

  function close() {
    if (!row) return;
    clearTimeout(timer);
    asking?.abort();
    row.remove();
    row = null;
    host?.classList.remove('searching');
    host = null;
    document.body.classList.remove('search-on');
    results.hidden = true;
    results.replaceChildren();
    state = 'idle';
    scroller.scrollTop = scrollTop;
  }

  // Opening a message: its chat, then older pages down to it if the device does not have it yet, then the flash on it.
  async function choose(item) {
    close();
    if (item.type === 'chat') return go('conversations', item.key);
    if (item.type === 'contact') return open.person(item.id);
    if (item.type === 'task') return open.task(item.id);
    if (item.type === 'project') return open.project(item.id);
    if (item.type === 'note') {
      if (!feed.view(item.id) && !(await feed.loadBack(item.received_at))) return notify('Нет связи: заметка ещё не загружена');
      const view = feed.view(item.id);
      return view ? open.note(view) : notify('Заметка не найдена');
    }
    await go('conversations', item.key);
    if (!feed.view(item.id) && !(await feed.loadBack(item.received_at))) return notify('Нет связи: сообщение ещё не загружено');
    requestAnimationFrame(() => feed.jump(item.id));
  }

  // The row to search in: an open chat's head, else the top bar.
  const shown = (node) => Boolean(node) && node.getClientRects().length > 0;
  const target = () => {
    const head = document.querySelector('#chat-bar .card-row');
    return shown(head) && !shown(document.querySelector('.topbar')) ? head : document.querySelector('.topbar');
  };
  document.addEventListener('click', (event) => { if (event.target.closest?.('.search-open')) openIn(target()); });
  document.addEventListener('keydown', (event) => {
    const typing = event.target.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""]');
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); openIn(target()); return; }
    if (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey && !document.querySelector('dialog[open]')) { event.preventDefault(); openIn(target()); }
  });
  // A section or a chat changes under an open search (a swipe, the system back): the search closes with it.
  return { open: () => openIn(target()), close, isOpen: () => Boolean(row), follow: () => { if (row && place() !== where) close(); } };
}
