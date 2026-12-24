// The task's log (owner, 2026-12-06: «лог — технические сведения по задаче»): what happened to the task, in words, by
// time — where and when it came from (the source message, whose and which channel), status changes and the time «в
// работе», who was given a role or taken out, messages and notes added, the result; who did each — I, the AI or the
// system. Read-only; the «Лог» tab of the task page draws it (taskpanes.js). Pure (tested in node).
import { describeChange, STATUSES } from './taskfold.js';
import { ROLE_KEYS, LIST_ROLES, partyOf, partyOfEvent } from './parties.js';
import { snippet } from './projection.js';
import { channelOf } from './convlist.js';
import { isNote } from './notes.js';

// The role titles of the log (participants.js ROLE_TITLES, kept here so the log stays pure).
const ROLE_TITLES = { members: 'Участник', author: 'Постановщик', counterparty: 'Контрагент', executors: 'Исполнитель', responsible: 'Ответственный', controller: 'Контролёр', watchers: 'Наблюдатель' };
const WHO = { me: 'вы', ai: 'ИИ', system: 'система' };
// What the log says itself; the rest of a change goes through describeChange.
const OWN = new Set(['op', 'title', 'status', 'roles', 'add', 'remove', 'report', 'order', 'resume_note', 'proposal', 'processor', 'confidence', 'alternatives']);

// The closing result: the report's `note` («Результат»; a cancel's reason); null — none.
export function resultOf(task) {
  const text = String(task?.report?.note ?? '').trim();
  return text || null;
}

// What «Ход работы» shows itself.
const FEED_OWN = new Set(['works_set', 'works_remove', 'items_add', 'items_set', 'items_remove', 'project_options', 'counterparty_options', 'counterparty_hint', 'keep']);
// «2026-12-25 10:00» and a moment as people write them.
const plainDays = (text) => text.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, (iso) => { const at = new Date(iso); return `${at.getDate()}.${String(at.getMonth() + 1).padStart(2, '0')} ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`; })
  .replace(/\d{4}-(\d{2})-(\d{2})/g, (_, month, day) => `${Number(day)}.${month}`);
const short = (text, size = 60) => (text.length > size ? `${text.slice(0, size - 1)}…` : text);
const listOf = (value) => (Array.isArray(value) ? value : value ? [value] : []);

// «Исполнитель: + Анна», «Участник: − Пётр» for what a roles change did against the roles before it.
function roleLines(before, change, nameOf) {
  const lines = [];
  for (const role of ROLE_KEYS) {
    if (change[role] === undefined) continue;
    const was = listOf(before[role]);
    const now = listOf(change[role] ?? (LIST_ROLES.has(role) ? [] : null));
    const added = now.filter((party) => !was.includes(party)).map(nameOf);
    const gone = was.filter((party) => !now.includes(party)).map(nameOf);
    if (added.length) lines.push(`${ROLE_TITLES[role]}: + ${added.join(', ')}`);
    if (gone.length) lines.push(`${ROLE_TITLES[role]}: − ${gone.join(', ')}`);
  }
  return lines;
}

// The roles a new task starts with, by person: «Я — постановщик, исполнитель».
function startRoles(change, nameOf) {
  const byParty = new Map();
  for (const role of ROLE_KEYS) for (const party of listOf(change[role])) byParty.set(party, [...(byParty.get(party) ?? []), ROLE_TITLES[role].toLowerCase()]);
  return [...byParty].map(([party, titles]) => `${nameOf(party)} — ${titles.join(', ')}`);
}

// Where a message came from: «начало…» (имя · канал); mine — the channel only.
function originOf(view, nameOf) {
  const party = partyOfEvent(view.event);
  const channel = channelOf(view.event);
  const who = party && party !== 'me' ? nameOf(party) : null;
  const by = [who, channel !== 'Я' ? channel : null].filter(Boolean).join(' · ');
  return `«${short(snippet(view))}»${by ? ` (${by})` : ''}`;
}

function messageLines(change, viewOf) {
  const lines = [];
  const notes = (change.add ?? []).map(viewOf).filter((view) => view && isNote(view));
  for (const note of notes) lines.push(`+ заметка «${short(snippet(note), 40)}»`);
  const others = (change.add?.length ?? 0) - notes.length;
  if (others > 0) lines.push(`+${others} сообщ.`);
  if (change.remove?.length) lines.push(`−${change.remove.length} сообщ.`);
  return lines;
}

// → [{ ts, who, text, messageId? }] by time. `nameOf(party)` — a person's name; `viewOf(id)` — a message view or null. `feed` — for «Ход
// работы» of the page (processpane.js), where the records and the report lines stand by themselves: they are left out, a ticked item
// says its words.
export function taskLog(task, { nameOf = (party) => party, viewOf = () => null, feed = false } = {}) {
  const stageName = (id) => task.kindNow?.stages?.find((stage) => stage.id === id)?.title ?? null;
  const items = new Map();
  const roles = {};
  let since = null;
  const entries = [];
  for (const { ts, author, change = {} } of task.history ?? []) {
    if (Object.keys(change).every((key) => ['op', 'order', 'items_order'].includes(key))) continue; // a drag of the manual order
    for (const item of [...(change.items_add ?? []), ...(change.items_set ?? [])]) if (item.text) items.set(item.id, item.text);
    const who = author === 'me' ? WHO.me : change.processor || author === 'ai' ? WHO.ai : author === 'system' ? WHO.system : nameOf(partyOf(author));
    const parts = [];
    let messageId;
    // A turn into a project or back says it in one line (toproject.js), not by its fields.
    if (feed && author === 'me' && change.op !== 'create' && change.reason) { if (change.status) since = null; entries.push({ ts, who, text: change.reason }); continue; }
    if (change.op === 'create') {
      const source = change.add?.[0] ? viewOf(change.add[0]) : null;
      parts.push(source ? `создана из сообщения ${originOf(source, nameOf)}` : 'создана');
      if (source) messageId = source.id;
      if (feed) { entries.push({ ts, who, text: parts[0], ...(messageId ? { messageId } : {}) }); since = change.status === 'doing' ? Date.parse(ts) : null; if (change.roles) Object.assign(roles, change.roles); continue; } // its fields stand on the page
      if (change.status && change.status !== 'todo') parts.push(STATUSES[change.status] ?? change.status);
      if (change.note) parts.push('с описанием');
    } else {
      if (change.title) parts.push(`название: ${change.title}`);
      if (feed && change.stage && stageName(change.stage)) parts.push(`этап: ${stageName(change.stage)}`);
      if (change.status && !(feed && change.stage && stageName(change.stage))) {
        let text = change.status === 'doing' ? '⚡ в работе' : change.status === 'todo' && change.resume_note ? '⏸ пауза' : STATUSES[change.status] ?? change.status;
        if (change.status !== 'doing' && since !== null) text += ` · в работе ${Math.max(1, Math.round((Date.parse(ts) - since) / 60_000))} мин`;
        parts.push(text);
      }
    }
    if (change.status) since = change.status === 'doing' ? Date.parse(ts) : null;
    if (feed && change.roles?.executors && change.op !== 'create') { // giving it on is one fact, not three roles
      const doing = change.roles.executors.filter((party) => party !== 'me');
      const { executors: _executors, controller: _controller, ...others } = change.roles;
      parts.push(doing.length ? `поручено: ${doing.map(nameOf).join(', ')}` : 'делаю сам', ...roleLines(roles, others, nameOf));
    } else if (change.roles) parts.push(...(change.op === 'create' ? startRoles(change.roles, nameOf) : roleLines(roles, change.roles, nameOf)));
    if (change.op !== 'create') parts.push(...messageLines(feed ? { ...change, add: (change.add ?? []).filter((id) => { const view = viewOf(id); return !view || !(isNote(view) || view.event?.payload?.data?.comment); }) } : change, viewOf));
    if (change.report) { const result = resultOf({ report: change.report }); parts.push(result ? `${change.status === 'cancelled' ? 'причина' : 'результат'}: ${result}` : 'отчёт'); }
    if (feed) for (const item of change.items_set ?? []) if (item.done !== undefined) parts.push(`${item.done ? '✓' : 'снова открыто:'} ${short(items.get(item.id) ?? 'пункт')}`);
    if (feed && change.op !== 'create' && change.items_add?.length) parts.push(`+ ${short(change.items_add.map((item) => item.text).join(', '), 80)}`);
    const rest = Object.fromEntries(Object.entries(change).filter(([key]) => !OWN.has(key) && !(feed && FEED_OWN.has(key)) && !(feed && key === 'stage' && (!change.stage || stageName(change.stage))) && !(change.op === 'create' && key === 'note')));
    if (Object.keys(rest).length) { const text = describeChange(rest); if (text !== 'изменена') parts.push(text); }
    if (change.roles) for (const role of ROLE_KEYS) if (change.roles[role] !== undefined) roles[role] = change.roles[role];
    if (!parts.length && feed) continue;
    if (!parts.length) parts.push(describeChange(change));
    entries.push({ ts, who, text: feed ? plainDays(parts.join(' · ')) : parts.join(' · '), ...(messageId ? { messageId } : {}) });
  }
  return entries.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
}
