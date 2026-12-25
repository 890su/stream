// «Уведомления» of the project app (design docs/plans/2026-12-25-project-app-design.md): what others did in the tasks the person sees —
// a new task, a new term, a status, a comment — the newest first. Built from the state the person has (the tasks' history and comments),
// nothing is stored for it but the mark «seen up to», a `view_change` of the list `when:notices` in the person's own journal, the same on
// every device. Pure but for noticeNodes().

export const NOTICES_VIEW = 'when:notices';
const BODY_MAX = 120;
const short = (text) => (text.length > BODY_MAX ? `${text.slice(0, BODY_MAX - 1)}…` : text);

// What one change of the history says, the status before it known.
function whatOf(change, before) {
  if (change.op === 'create') return 'новая задача';
  if (change.status !== undefined) {
    if (change.status === 'done') return before === 'review' ? 'работа принята' : 'задача закрыта';
    if (change.status === 'cancelled') return 'задача отменена';
    if (['review', 'done', 'cancelled'].includes(before)) return 'снова в работе';
    return 'статус изменён';
  }
  if (change.due !== undefined) return 'новый срок';
  if (change.title !== undefined || change.note !== undefined) return 'задача изменена';
  if (['items_add', 'items_set', 'items_remove', 'items_order'].some((key) => change[key] !== undefined)) return 'пункты изменены';
  if (change.works_set !== undefined) return 'новая строка работы';
  if (change.report !== undefined) return 'отчёт';
  return null;
}

// `tasks` — the tasks the person sees (with `history` as src/share/view.ts builds it); `comments` — comment events; `nameOf(author)` — a name.
// Returns [{ id, ts, title, body, task }].
export function noticeItems(tasks, comments, { nameOf = () => '', me = 'me' } = {}) {
  const items = [];
  const byId = new Map(tasks.map((task) => [task.id, task]));
  for (const task of tasks) {
    let status = null;
    for (const { ts, author, change } of task.history ?? []) {
      const what = author !== me ? whatOf(change, status) : null;
      if (change.status !== undefined) status = change.status;
      if (what) items.push({ id: `${task.id}|${ts}`, ts, title: `${nameOf(author)}: ${what}`, body: task.title, task: task.id });
    }
  }
  for (const event of comments) {
    const task = byId.get(event.payload?.data?.comment?.task);
    if (!task || event.author === me) continue;
    const text = (event.payload.text ?? '').trim();
    items.push({ id: event.id, ts: event.ts, title: `${nameOf(event.author)} пишет`, body: short(text ? `${task.title} — «${text}»` : `${task.title} — фото`), task: task.id });
  }
  return items.sort((a, b) => b.ts.localeCompare(a.ts));
}

export const unseenCount = (items, seen) => items.filter((item) => !seen || item.ts > seen).length;

const timeWord = (ts, now) => {
  const at = new Date(ts);
  const sameDay = at.toDateString() === now.toDateString();
  return sameDay ? at.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : at.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
};

// The rows of the section: new ones (after `seen`) stand out; a tap opens the task.
export function noticeNodes(items, { seen = null, now = new Date(), onOpen }) {
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'Пока ничего нового. Здесь будет, когда вам поручат задачу, напишут или изменят срок.';
    return [empty];
  }
  return items.map((item) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `notice-row${!seen || item.ts > seen ? ' fresh' : ''}`;
    const text = document.createElement('span');
    text.className = 'notice-text';
    const title = document.createElement('b');
    title.textContent = item.title;
    const body = document.createElement('small');
    body.textContent = item.body;
    text.append(title, body);
    const when = document.createElement('small');
    when.className = 'notice-time';
    when.textContent = timeWord(item.ts, now);
    row.append(text, when);
    row.onclick = () => onOpen(item.task);
    return row;
  });
}
