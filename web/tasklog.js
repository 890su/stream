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

// → [{ ts, who, text, messageId? }] by time. `nameOf(party)` — a person's name; `viewOf(id)` — a message view or null.
export function taskLog(task, { nameOf = (party) => party, viewOf = () => null } = {}) {
  const roles = {};
  let since = null;
  const entries = [];
  for (const { ts, author, change = {} } of task.history ?? []) {
    if (Object.keys(change).every((key) => ['op', 'order', 'items_order'].includes(key))) continue; // a drag of the manual order
    const who = author === 'me' ? WHO.me : change.processor || author === 'ai' ? WHO.ai : author === 'system' ? WHO.system : nameOf(partyOf(author));
    const parts = [];
    let messageId;
    if (change.op === 'create') {
      const source = change.add?.[0] ? viewOf(change.add[0]) : null;
      parts.push(source ? `создана из сообщения ${originOf(source, nameOf)}` : 'создана');
      if (source) messageId = source.id;
      if (change.status && change.status !== 'todo') parts.push(STATUSES[change.status] ?? change.status);
      if (change.note) parts.push('с описанием');
    } else {
      if (change.title) parts.push(`название: ${change.title}`);
      if (change.status) {
        let text = change.status === 'doing' ? '⚡ в работе' : change.status === 'todo' && change.resume_note ? '⏸ пауза' : STATUSES[change.status] ?? change.status;
        if (change.status !== 'doing' && since !== null) text += ` · в работе ${Math.max(1, Math.round((Date.parse(ts) - since) / 60_000))} мин`;
        parts.push(text);
      }
    }
    if (change.status) since = change.status === 'doing' ? Date.parse(ts) : null;
    if (change.roles) parts.push(...(change.op === 'create' ? startRoles(change.roles, nameOf) : roleLines(roles, change.roles, nameOf)));
    if (change.op !== 'create') parts.push(...messageLines(change, viewOf));
    if (change.report) { const result = resultOf({ report: change.report }); parts.push(result ? `${change.status === 'cancelled' ? 'причина' : 'результат'}: ${result}` : 'отчёт'); }
    const rest = Object.fromEntries(Object.entries(change).filter(([key]) => !OWN.has(key) && !(change.op === 'create' && key === 'note')));
    if (Object.keys(rest).length) { const text = describeChange(rest); if (text !== 'изменена') parts.push(text); }
    if (change.roles) for (const role of ROLE_KEYS) if (change.roles[role] !== undefined) roles[role] = change.roles[role];
    if (!parts.length) parts.push(describeChange(change));
    entries.push({ ts, who, text: parts.join(' · '), ...(messageId ? { messageId } : {}) });
  }
  return entries.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
}
