// Renders notebook notes and reminder tiles using independent filters controlled by the notebook's left panel.
import { dayKey, dayLabel } from './days.js';
import { setIcon } from './icons.js';
import { NOTE_FILTERS, filterNotes, linkItems, liveNotes, reminderOf } from './notes.js';
import { makeCorrection } from './shared.js';
import { snoozeMenu } from './snooze.js';

const PAGE = 50;
const LINK_ICONS = { chat: 'chat', person: 'person', counterparty: 'group', task: 'task' };
const EMPTY = {
  all: 'Заметок пока нет. Текст, написанный на общем экране без получателя, станет заметкой.',
  free: 'Все заметки с чем-то связаны.',
  remind: 'Напоминаний нет.',
  fired: 'Сейчас напоминать не о чем.',
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function chip(className, text, onClick, iconName = null) {
  const node = element('button', `chip ${className}`);
  node.type = 'button';
  if (iconName) node.append(setIcon(element('span', 'note-chip-icon'), iconName));
  node.append(element('span', 'note-chip-text', text));
  node.onclick = (event) => { event.stopPropagation(); onClick(node); };
  return node;
}

const moment = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const clock = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });
const shortDay = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' });
const KIND_WORDS = { voice: 'Голосовое', photo: 'Фото', file: 'Файл', link: 'Ссылка' };

// «Напоминания · заметки» in «Чат»: the notes whose time has come, as one tile of their own. `due` — dueReminders();
// `onOpen()` shows them in the list «Заметки». No swipes: a reminder is cleared or put off on the note itself.
export function reminderTile(due, { now = new Date(), onOpen }) {
  const { count, latest } = due;
  const at = new Date(latest.remind.until);
  const words = latest.text.replace(/\s+/g, ' ').trim() || KIND_WORDS[latest.event.kind] || 'Заметка';
  const row = element('div', 'conv-tile note-due unread');
  const body = element('button', 'conv-body');
  body.type = 'button';
  body.setAttribute('aria-label', `Напоминания, заметки: ${count}. ${words}`);
  const main = element('div', 'conv-main');
  const head = element('div', 'conv-head');
  head.append(setIcon(element('span', 'note-due-icon'), 'bell'), element('span', 'conv-title', 'Напоминания · заметки'));
  main.append(head, element('div', 'conv-snippet', words));
  const side = element('div', 'conv-side');
  side.append(element('span', 'conv-time', at.toDateString() === now.toDateString() ? clock.format(at) : shortDay.format(at)),
    element('span', 'conv-badge', count > 99 ? '99+' : String(count)));
  body.append(main, side);
  body.onclick = () => onOpen();
  row.append(body);
  return row;
}

// What the list does to a note and where its links lead. `details()` — the right panel (details.js), set up after the
// feed.
export function createNoteActions({ queue, notify, goTo, details }) {
  const set = (view, until) => queue(makeCorrection(view.id, until ? 'remind' : 'unremind', until ? { until } : {})).catch((error) => notify(error.message));
  return {
    remind: async (view, until) => {
      const before = view.remind?.until ?? null;
      await set(view, until);
      notify(until ? `Напомню ${moment.format(new Date(until))}` : 'Напоминание снято', { label: 'Вернуть', run: () => set(view, before) });
    },
    open: (kind, id) => {
      if (kind === 'chat') goTo(id);
      else if (kind === 'task') details().openTask(id);
      else if (kind === 'person') details().openPerson(id);
      else details().openCounterparty(id);
    },
  };
}

// `redraw()` — the centre again; `actions` — { remind(view, until | null), open(kind, id) }; `queueConfig()` — the times
// of «Отложить»; `hasOlder()` / `loadOlder()` — the journal's earlier pages.
export function createNotesList({ redraw, actions, queueConfig, hasOlder, loadOlder }) {
  let filter = 'all';
  let selection = { tags: [], facet: null, query: '' }; // independent of chat/task filters
  let shown = PAGE;
  let head = { title: 'Заметки' };

  const pick = (next) => {
    const change = typeof next === 'string' ? { filter: next, tags: [], facet: null, query: '' } : next;
    if (change.filter !== undefined) filter = NOTE_FILTERS.some((item) => item.id === change.filter) ? change.filter : 'all';
    selection = { ...selection, ...change };
    shown = PAGE;
  };
  const again = (change) => { change(); redraw(); };

  function card(view, { node, context, now }) {
    const box = element('div', 'note-card');
    box.dataset.note = view.id;
    box.append(node(view, false));
    const links = linkItems(view, context).map((item) => {
      const link = chip('suggest note-link', item.title, () => actions.open(item.kind, item.id), LINK_ICONS[item.kind]);
      link.title = item.title;
      return link;
    });
    if (reminderOf(view, now) === 'fired') {
      links.push(chip('on note-done', 'Готово', () => actions.remind(view, null), 'check'),
        chip('suggest note-later', 'Отложить', (button) => snoozeMenu(button, { config: queueConfig(), onPick: (until) => actions.remind(view, until) }), 'clock'));
    }
    if (links.length) { const row = element('div', 'note-links'); row.append(...links); box.append(row); }
    return box;
  }

  // `views` — all messages; `context` — { keys, tasksById, conversations, people, counterparties }; `tags` — the tag
  // filter of the left panel; `node(view)` — the note's bubble.
  function nodes({ views, context, now = new Date(), node }) {
    const all = liveNotes(views);
    const wanted = selection.tags;
    const count = (id) => filterNotes(all, { ...context, ...selection, filter: id, now }).length;
    if (filter === 'fired' && !count('fired')) filter = 'all';
    const found = filterNotes(all, { ...context, ...selection, filter, now });
    const label = selection.facet?.title || wanted.join(', ') || (filter === 'all' ? '' : NOTE_FILTERS.find((item) => item.id === filter)?.title);
    head = { title: label ? `Заметки · ${label}` : 'Заметки', count: found.length };

    const out = [];

    let day;
    for (const view of found.slice(0, shown)) {
      const date = new Date(view.event.ts);
      // By days where the list goes by time of writing; reminders go by their own time.
      if ((filter === 'all' || filter === 'free') && dayKey(date) !== day) { day = dayKey(date); out.push(element('div', 'date-pill', dayLabel(date))); }
      out.push(card(view, { node, context, now }));
    }
    if (!found.length) out.push(element('div', 'empty', wanted.length || selection.facet || selection.query ? 'По этим фильтрам заметок нет.' : EMPTY[filter]));
    if (found.length > shown) out.push(chip('suggest note-more', `Показать ещё · ${found.length - shown}`, () => again(() => { shown += PAGE; })));
    else if (hasOlder()) out.push(chip('suggest note-more', 'Загрузить раньше', () => loadOlder()));
    return out;
  }

  return { nodes, show: pick, selection: () => ({ ...selection, filter, tags: [...selection.tags] }), head: () => head };
}
