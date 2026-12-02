// The conversation list on the main screen (owner, 2026-12-02): the group chosen in the left panel (convfilter.js — Все,
// Непрочитанные, Ждут решения, С задачами, Прочитанные, Архив) as one flat list, the newest message on top. No sections
// and no moving: a conversation read or answered only changes its tile's style. Before that (2026-11-22 … 2026-12-01)
// the queue had sections with the longest waiting on top and a folded «Архив» under them. An empty «Непрочитанные» says
// «Всё распределено ✓» with how many were dealt with today (design 2026-11-23); the top bar counts the waiting ones
// (viewswitch.js). Tiles, swipes (and the mouse at a tile's edge) — convlist.js, convquick.js. feed.js places the nodes
// and keeps the row being read across redraws (scrollpin.js).
import { convRow } from './convlist.js';
import { handledToday } from './queue.js';
import { createArchive } from './convarchive.js';
import { PULSE_DEFAULTS } from './pulse.js';
import { filterConversations } from './convfilter.js';

const EMPTY = {
  all: 'Бесед пока нет.',
  decide: 'Ничего не ждёт вашего решения.',
  tasks: 'Нет бесед с открытыми задачами.',
  read: 'Прочитанных бесед нет.',
  archive: 'Разобранных бесед пока нет.',
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// `scroller`, `list` — the centre; `render(options)` — the centre's redraw (pin, reveal); `active()` — the queue is on
// screen; `open(key)` — a tap on a tile opens that conversation.
export function createQueueHome({ scroller, list, render, active, hasOlder, loadOlder, convQuick, limits, open }) {
  const pages = createArchive({ scroller, list, active, hasOlder, loadOlder,
    render: ({ pin = null } = {}) => render({ quiet: true, pin }) });

  // `conversations` — all of them with their queue (conversations.js); `filter` — the group; `tags` — the tag filter;
  // `questions` — the AI's waiting questions by message (questions.js), «❓ …» on a tile.
  function nodes({ conversations, filter = 'all', tags, counterparties, questions = new Map(), now = new Date() }) {
    const tagged = (view) => tags.every((tag) => view.tags.includes(tag));
    const shown = conversations.filter((item) => item.views.some(tagged));
    const hotHours = (limits.pulse ?? PULSE_DEFAULTS).hot_wait_hours;
    // A conversation that waits for nothing is drawn as a handled one («разобрана …», «отложена до …»).
    const tile = (item) => {
      const archived = !item.queue?.waiting;
      return convRow(item, { now, hotHours, counterparties, questions, archived, taskTools: filter !== 'archive', looks: limits.channel_looks ?? {}, decorate: archived ? convQuick?.decorateArchived : convQuick?.decorate, on: {
        open: (key) => open(key),
        newTask: convQuick?.newTask ? (conversation, title) => convQuick.newTask(conversation, title) : null,
        chooseLink: convQuick?.chooseLink ? (conversation) => convQuick.chooseLink(conversation) : null,
        remind: convQuick?.remind ? (row, conversation) => convQuick.remind(row, conversation) : null,
        unlink: convQuick?.unlink ? (conversation) => convQuick.unlink(conversation) : null,
        openTask: convQuick?.openTask ? (id) => convQuick.openTask(id) : null,
        done: convQuick?.done ? (task) => convQuick.done(task) : null,
        unlinkTask: convQuick?.unlinkTask ? (conversation, task) => convQuick.unlinkTask(conversation, task) : null,
      } });
    };
    const items = filterConversations(shown, filter);
    if (!items.length) {
      if (tags.length) return [element('div', 'empty', 'Под фильтр ничего не подходит.')];
      if (filter === 'new') {
        const done = element('div', 'empty queue-done');
        done.append(element('strong', 'queue-done-title', 'Всё распределено ✓'), element('span', 'queue-done-count', ` · разобрано сегодня: ${handledToday(conversations, now)}`));
        return [done];
      }
      return [element('div', 'empty', EMPTY[filter] ?? EMPTY.all)];
    }
    // Older journal pages bring more conversations to the groups that hold quiet ones.
    return pages.nodes(items, tile, filter, ['all', 'read', 'archive'].includes(filter));
  }

  return { nodes };
}
