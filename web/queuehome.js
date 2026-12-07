// The conversation list on the main screen (owner, 2026-12-02): the group chosen in the left panel (convfilter.js — Все,
// Непрочитанные, Ждут решения, С задачами, Прочитанные, Архив; «Все» — without the archive) as one flat list, the newest
// message on top. No sections and no moving: a conversation read or answered only changes its tile's style. Before that (2026-11-22 … 2026-12-01)
// the queue had sections with the longest waiting on top and a folded «Архив» under them. An empty «Непрочитанные» says
// «Всё распределено ✓» with how many were dealt with today (design 2026-11-23); the top bar counts the waiting ones
// (viewswitch.js). Tiles, swipes (and the mouse at a tile's edge) — convlist.js, convquick.js. feed.js places the nodes
// and keeps the row being read across redraws (scrollpin.js).
import { convRow } from './convlist.js';
import { handledToday } from './queue.js';
import { createArchive } from './convarchive.js';
import { PULSE_DEFAULTS } from './pulse.js';
import { filterConversations } from './convfilter.js';
import { reminderTile } from './notesview.js';
import { reviewTile } from './dayreview.js';

const EMPTY = {
  all: 'Чатов вне архива нет.',
  decide: 'Ничего не ждёт вашего решения.',
  tasks: 'Нет чатов с открытыми задачами.',
  read: 'Прочитанных чатов нет.',
  archive: 'Разобранных чатов пока нет.',
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// `scroller`, `list` — the centre; `render(options)` — the centre's redraw (pin, reveal); `active()` — the queue is on
// screen; `open(key)` — a tap on a tile opens that conversation.
export function createQueueHome({ scroller, list, render, active, hasOlder, loadOlder, convQuick, limits, open, openReminders }) {
  const pages = createArchive({ scroller, list, active, hasOlder, loadOlder,
    render: ({ pin = null } = {}) => render({ quiet: true, pin }) });

  // `conversations` — all of them with their queue (conversations.js); `filter` — the group; `tags` — the tag filter;
  // `questions` — the AI's waiting questions by message (questions.js), «❓ …» on a tile; `reminders` — the notes whose
  // time has come (notes.js dueReminders), one tile on top of «Все» and «Непрочитанные».
  function nodes({ conversations, filter = 'all', tags, counterparties, questions = new Map(), reminders = null, review = [], now = new Date() }) {
    const tagged = (view) => tags.every((tag) => view.tags.includes(tag));
    const shown = conversations.filter((item) => item.views.some(tagged));
    const hotHours = (limits.pulse ?? PULSE_DEFAULTS).hot_wait_hours;
    // A conversation that waits for nothing is drawn as a handled one («разобрана …», «отложена до …»).
    const tile = (item) => {
      const archived = !item.queue?.waiting;
      return convRow(item, { now, hotHours, counterparties, questions, archived, looks: limits.channel_looks ?? {}, decorate: archived ? convQuick?.decorateArchived : convQuick?.decorate, on: {
        open: (key) => open(key),
        openTask: convQuick?.openTask ? (id) => convQuick.openTask(id) : null,
        remind: convQuick?.remind ? (row, conversation) => convQuick.remind(row, conversation) : null,
      } });
    };
    const items = filterConversations(shown, filter);
    const lead = filter === 'all' || filter === 'new';
    // The reviews that are due (dayreview.js, reviews.js) and the notes whose time has come, on top.
    const top = [...(lead ? (review ?? []).map(reviewTile) : []), ...(reminders && lead ? [reminderTile(reminders, { now, onOpen: openReminders })] : [])];
    if (!items.length) {
      if (top.length) return top;
      if (tags.length) return [element('div', 'empty', 'Под фильтр ничего не подходит.')];
      if (filter === 'new') {
        const done = element('div', 'empty queue-done');
        done.append(element('strong', 'queue-done-title', 'Всё распределено ✓'), element('span', 'queue-done-count', ` · разобрано сегодня: ${handledToday(conversations, now)}`));
        return [done];
      }
      return [element('div', 'empty', EMPTY[filter] ?? EMPTY.all)];
    }
    // Only the archive grows from older journal pages: what waits is loaded at once (feedpage.js, `fillSince`).
    return [...top, ...pages.nodes(items, tile, filter, filter === 'archive')];
  }

  return { nodes };
}
