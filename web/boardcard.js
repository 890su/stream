// A card of the project board (board design 2026-12-15, stage 1, after Trello): a stripe of the priority, the title, the
// task's own tags, then one row of marks — the due as a word, ⚡ / «жду» / «проверка», the items «2/5», my comments, with
// whom — and the one who does it as a round mark. A task untouched for 14 days fades. «Готово», ⚡, the drag and «⋯» come
// from the same taskquick.js / taskdrag.js as the list's row; the list's rows do not change.
import { dueLabel } from './tasklist.js';
import { sharePart } from './given.js';
import { itemsProgress, isOpen } from './taskfold.js';
import { partyName } from './parties.js';
import { commentViews } from './cardtalk.js';
import { withWhom } from './conversations.js';
import { startDay } from './boxes.js';
import { icon } from './icons.js';

export const STALE_DAYS = 14;
const DAY_MS = 86_400_000;
const shortDay = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' });
const STATE_MARKS = { doing: { kind: 'doing', text: 'в работе' }, waiting: { kind: 'waiting', text: 'жду' }, review: { kind: 'review', text: 'проверка' }, inbox: { kind: 'inbox', text: 'разобрать' }, deferred: { kind: 'deferred', text: 'отложено' } };

// Two letters of a name: «Анна Новак» → «АН».
export const initialsOf = (name) => String(name ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => Array.from(part)[0]).join('').toLocaleUpperCase('ru');

// The card's field (boardgroups.js CARD_FIELDS) a mark belongs to.
const FIELD_OF = { due: 'due', start: 'due', doing: 'state', waiting: 'state', review: 'state', inbox: 'state', deferred: 'state', proposed: 'state', items: 'items', comments: 'comments', share: 'party', party: 'party' };

// What a card shows, pure (tested in node): { stripe (0–3), title, tags [], marks [{ kind, text, state? }], doer
// { name, initials } | null, stale }. `views` — the task's messages; `fields` — a Set of the fields to show (null: all).
export function cardFacts(task, views = [], { now = new Date(), fields = null, staleDays = STALE_DAYS } = {}) {
  const facts = allFacts(task, views, now, staleDays);
  if (!fields) return facts;
  return { ...facts, tags: fields.has('tags') ? facts.tags : [], marks: facts.marks.filter((mark) => fields.has(FIELD_OF[mark.kind])), doer: fields.has('doer') ? facts.doer : null };
}

function allFacts(task, views, now, staleDays) {
  const marks = [];
  const due = dueLabel(task, now);
  if (due) marks.push({ kind: 'due', text: due.text, state: due.state });
  else if (startDay(task) && isOpen(task)) marks.push({ kind: 'start', text: shortDay.format(new Date(`${startDay(task)}T00:00:00`)) });
  const state = STATE_MARKS[task.status];
  if (state && !(task.given && task.status === 'inbox')) marks.push({ ...state });
  if (task.proposed === 'done') marks.push({ kind: 'proposed', text: 'готово?' });
  if (itemsProgress(task)) {
    const left = (task.items ?? []).some((item) => !item.done) || (task.kids ?? []).some(isOpen);
    marks.push({ kind: 'items', text: itemsProgress(task), state: left ? 'open' : 'full' });
  }
  const comments = commentViews(views).filter((view) => !view.deleted).length;
  if (comments) marks.push({ kind: 'comments', text: String(comments) });
  const share = sharePart(task);
  if (share) marks.push({ kind: 'share', text: share });
  const party = task.counterpartyTitle ?? withWhom(views)[0];
  if (party) marks.push({ kind: 'party', text: party });
  const who = task.roles?.executors?.[0] ?? task.roles?.responsible;
  const name = !share && who && who !== 'me' ? partyName(who, views) : '';
  const touched = Date.parse(task.updatedAt ?? task.createdAt ?? '');
  const stale = staleDays > 0 && isOpen(task) && task.status !== 'deferred' && Number.isFinite(touched) && now.getTime() - touched >= staleDays * DAY_MS;
  return {
    stripe: Math.max(0, Math.min(3, Number(task.priority) || 0)),
    title: task.title,
    tags: (task.tags ?? []).slice(0, 3),
    marks,
    doer: name ? { name, initials: initialsOf(name) } : null,
    stale,
    staleDays: stale ? Math.floor((now.getTime() - touched) / DAY_MS) : 0,
  };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const MARK_ICONS = { due: 'calendar', start: 'date', doing: 'bolt', waiting: 'hourglass', review: 'check', items: 'check', comments: 'chat', party: 'person', share: 'person', inbox: 'inbox', deferred: 'clock' };

// The card: a `.task-item.board-card` (so the drag and «Готово» of taskquick.js work on it as on a row). opts: { onOpen,
// quick, group, onDrop, now, fields }.
export function boardCard(task, views, { onOpen, quick, group, onDrop, now = new Date(), fields = null, staleDays = STALE_DAYS }) {
  const facts = cardFacts(task, views, { now, fields, staleDays });
  const item = element('div', `task-item board-card ${task.status}${facts.stripe ? ` prio-${facts.stripe}` : ''}${facts.stale ? ' stale' : ''}`);
  item.dataset.task = task.id;
  if (group !== null && group !== undefined) item.dataset.group = group;
  const main = element('button', 'task-main board-card-main');
  main.type = 'button';
  const text = element('span', 'task-text');
  text.append(element('span', 'task-title board-card-title', facts.title));
  if (facts.tags.length) {
    const tags = element('span', 'board-card-tags');
    for (const tag of facts.tags) tags.append(element('span', 'board-tag', `#${tag}`));
    text.append(tags);
  }
  if (facts.marks.length || facts.doer) {
    const foot = element('span', 'board-card-foot');
    const marks = element('span', 'board-card-marks');
    for (const mark of facts.marks) {
      const node = element('span', `board-mark ${mark.kind}${mark.state ? ` ${mark.state}` : ''}`);
      const glyph = element('span', 'board-mark-icon');
      glyph.append(icon(MARK_ICONS[mark.kind] ?? 'tag'));
      node.append(glyph, element('span', 'board-mark-text', mark.text));
      if (mark.kind === 'comments') node.title = `Комментарии: ${mark.text}`;
      marks.append(node);
    }
    foot.append(marks);
    if (facts.doer) {
      const doer = element('span', 'board-doer', facts.doer.initials);
      doer.title = facts.doer.name;
      doer.setAttribute('aria-label', `Делает: ${facts.doer.name}`);
      foot.append(doer);
    }
    text.append(foot);
  }
  if (facts.stale) main.title = `Без движения ${facts.staleDays} дн.`;
  main.append(text);
  main.onclick = () => onOpen(task.id);
  item.append(main);
  quick?.decorate(item, task, { onDrop, board: true });
  return item;
}
