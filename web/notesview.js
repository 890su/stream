// Renders the notebook board and reminder tiles using the notebook's own filters.
import { setIcon } from './icons.js';
import { NOTE_FILTERS, filterNotes, linkItems, liveNotes, reminderOf, styleEntry, noteSections } from './notes.js';
import { snippet } from './projection.js';
import { makeCorrection } from './shared.js';
import { snoozeMenu } from './snooze.js';

const PAGE = 50;
const LINK_ICONS = { chat: 'chat', person: 'person', counterparty: 'group', task: 'task' };
const EMPTY = {
  all: 'Здесь появятся ваши заметки.',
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
export function createNoteActions({ queue, notify, goTo, details, create }) {
  const set = (view, until) => queue(makeCorrection(view.id, until ? 'remind' : 'unremind', until ? { until } : {})).catch((error) => notify(error.message));
  return {
    create,
    style: (view, change) => queue(styleEntry(view.id, change)).catch((error) => notify(error.message)),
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
export function createNotesList({ redraw, actions, queueConfig, hasOlder, loadOlder, colors = [] }) {
  let filter = 'all';
  let selection = { tags: [], facet: null, query: '' }; // independent of chat/task filters
  let shown = PAGE;
  let head = { title: 'Заметки' };
  let single = false;
  try { single = localStorage.getItem('stream.notesLayout') === 'single'; } catch { /* optional preference */ }

  const pick = (next) => {
    const change = typeof next === 'string' ? { filter: next, tags: [], facet: null, query: '' } : next;
    if (change.filter !== undefined) filter = NOTE_FILTERS.some((item) => item.id === change.filter) ? change.filter : 'all';
    selection = { ...selection, ...change };
    shown = PAGE;
  };
  const again = (change) => { change(); redraw(); };

  function tool(name, label, action, className = '') {
    const button = element('button', 'note-tool ' + className);
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.append(setIcon(element('span', 'note-tool-icon'), name));
    button.onclick = action;
    return button;
  }

  function toolbar() {
    const bar = element('div', 'notebook-toolbar');
    const add = tool('plus', 'Создать заметку', () => actions.create(selection), 'note-create');
    add.append(element('span', '', 'Новая заметка…'));
    const toggle = tool(single ? 'board' : 'list', single ? 'Показать сеткой' : 'Показать списком', () => again(() => {
      single = !single;
      try { localStorage.setItem('stream.notesLayout', single ? 'single' : 'board'); } catch { /* in-memory only */ }
    }));
    bar.append(add, toggle);
    return bar;
  }

  function card(view, { node, context, now }) {
    const box = element('article', 'note-card');
    box.dataset.note = view.id;
    box.dataset.id = view.id;
    box.tabIndex = 0;
    box.setAttribute('aria-label', 'Открыть заметку: ' + snippet(view));
    const { pinned = false, color = 'plain' } = view.noteStyle ?? {};
    box.dataset.color = color;
    const pin = tool('tack', pinned ? 'Открепить' : 'Закрепить', () => actions.style(view, { pinned: !pinned }), 'note-pin');
    pin.setAttribute('aria-pressed', String(pinned));
    box.append(pin, node(view, false));
    if (view.tags.length) {
      const tags = element('div', 'note-labels');
      tags.append(...view.tags.map((tag) => element('span', 'note-label', tag)));
      box.append(tags);
    }
    const links = linkItems(view, context).map((item) => {
      const link = chip('suggest note-link', item.title, () => actions.open(item.kind, item.id), LINK_ICONS[item.kind]);
      link.title = item.title;
      return link;
    });
    const pickTime = (button) => snoozeMenu(button, { config: queueConfig(), onPick: (until) => actions.remind(view, until) });
    const reminder = reminderOf(view, now);
    if (reminder) links.unshift(chip('suggest note-time ' + reminder, moment.format(new Date(view.remind.until)), pickTime, 'bell'));
    if (reminder === 'fired') {
      links.push(chip('on note-done', 'Готово', () => actions.remind(view, null), 'check'),
        chip('suggest note-later', 'Отложить', pickTime, 'clock'));
    }
    if (links.length) { const row = element('div', 'note-links'); row.append(...links); box.append(row); }
    const tools = element('div', 'note-tools');
    const palette = element('div', 'note-palette');
    palette.hidden = true;
    const paint = tool('palette', 'Цвет заметки', () => {
      palette.hidden = !palette.hidden;
      paint.setAttribute('aria-expanded', String(!palette.hidden));
      if (!palette.hidden) palette.replaceChildren(...colors.map((option) => {
        const swatch = element('button', 'note-swatch');
        swatch.type = 'button';
        swatch.dataset.color = option.id;
        swatch.title = option.label;
        swatch.setAttribute('aria-label', option.label);
        swatch.setAttribute('aria-pressed', String(color === option.id));
        swatch.onclick = () => {
          palette.hidden = true;
          paint.setAttribute('aria-expanded', 'false');
          if (option.id !== color) actions.style(view, { color: option.id });
        };
        return swatch;
      }));
    });
    paint.setAttribute('aria-expanded', 'false');
    const more = tool('more', 'Другие действия с заметкой');
    more.dataset.actions = '';
    if (colors.length) tools.append(paint);
    tools.append(tool('bell', 'Напомнить', (event) => pickTime(event.currentTarget)), more);
    box.append(tools, palette);
    return box;
  }

  // `views` — all messages; `context` — { keys, tasksById, conversations, people, counterparties }; `tags` — the tag
  // filter of the left panel; `node(view)` — the cached media and text preview.
  function nodes({ views, context, now = new Date(), node }) {
    const all = liveNotes(views);
    const wanted = selection.tags;
    const count = (id) => filterNotes(all, { ...context, ...selection, filter: id, now }).length;
    if (filter === 'fired' && !count('fired')) filter = 'all';
    const found = filterNotes(all, { ...context, ...selection, filter, now });
    const label = selection.facet?.title || wanted.join(', ') || (filter === 'all' ? '' : NOTE_FILTERS.find((item) => item.id === filter)?.title);
    head = { title: label ? `Заметки · ${label}` : 'Заметки', count: found.length };

    const out = [toolbar()];
    let remaining = shown;
    for (const group of noteSections(found, filter)) {
      if (!remaining || !group.notes.length) break;
      if (group.title) out.push(element('h2', 'note-group-title', group.title));
      const board = element('div', single ? 'note-board single' : 'note-board');
      const page = group.notes.slice(0, remaining);
      board.append(...page.map((view) => card(view, { node, context, now })));
      remaining -= page.length;
      out.push(board);
    }
    if (!found.length) out.push(element('div', 'empty', wanted.length || selection.facet || selection.query ? 'По этим фильтрам заметок нет.' : EMPTY[filter]));
    if (found.length > shown) out.push(chip('suggest note-more', `Показать ещё · ${found.length - shown}`, () => again(() => { shown += PAGE; })));
    else if (hasOlder()) out.push(chip('suggest note-more', 'Загрузить раньше', () => loadOlder()));
    return out;
  }

  // Keep DOM and keyboard order. Each card occupies just enough grid rows for its own content.
  let observer;
  function layout(list) {
    observer?.disconnect();
    if (single || !list.querySelector('.note-board') || typeof ResizeObserver !== 'function') return;
    const fit = (cards) => {
      const heights = cards.map((card) => card.offsetHeight);
      cards.forEach((card, index) => { card.style.gridRowEnd = 'span ' + (heights[index] + 10); });
    };
    observer ??= new ResizeObserver((entries) => fit(entries.map((entry) => entry.target)));
    const cards = [...list.querySelectorAll('.note-card')];
    fit(cards);
    for (const card of cards) observer.observe(card);
    for (const board of list.querySelectorAll('.note-board')) board.classList.add('fitted');
  }
  return { nodes, layout, show: pick, selection: () => ({ ...selection, filter, tags: [...selection.tags] }), head: () => head };
}
