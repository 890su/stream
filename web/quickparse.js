// The quick add's line (CONCEPT.md §2.12, owner 2026-12-02, after Doit.im's smart add): the signs in the text set the
// task's fields, the rest is the title.
//   #Проект — a project (by its name; an unknown one is a tag)      @Контекст — a context (an unknown one stays in the title)
//   &метка — a tag                                                  !  !!  !!!  (or !1 !2 !3) — the priority
//   ^дата — when to take it on: сегодня, завтра, послезавтра, пн…вс, «через 3 дня», 5.12, 5.12.2026, with 10:00
//   ~ — someday
// What is left is read for dates in plain words (textdates.js, owner 2026-12-24): «завтра в 15:00», «до пятницы», «напомни за час».
// Dates in Russian are read without the AI. Pure: no DOM — tested in node.
import { localDay, addDays } from './boxes.js';
import { contextByName } from './contexts.js';
import { dueDay } from './taskfold.js';
import { readDates, titleWithout, foundChange } from './textdates.js';

const DAY_STEMS = [['пн', 'понедельник'], ['вт', 'вторник'], ['ср', 'сред'], ['чт', 'четверг'], ['пт', 'пятниц'], ['сб', 'суббот'], ['вс', 'воскресен']];
const weekdayOf = (word) => {
  const w = word.toLowerCase().replace(/[.,;]+$/, '');
  const index = DAY_STEMS.findIndex(([short, stem]) => w === short || w.startsWith(stem));
  return index < 0 ? null : (index + 1) % 7; // Date.getDay(): 0 Sunday … 6 Saturday
};

const TIME = /^(?:в\s+)?(\d{1,2}):(\d{2})$/;
const pad = (n) => String(n).padStart(2, '0');
const timeOf = (token) => {
  const match = TIME.exec(token ?? '');
  return match && Number(match[1]) < 24 && Number(match[2]) < 60 ? `${pad(Number(match[1]))}:${match[2]}` : null;
};

// A date read from tokens[i…]: { date: 'YYYY-MM-DD', time, used } or null. `now` — the day it is counted from.
export function readDate(tokens, i, now = new Date()) {
  const first = String(tokens[i] ?? '').replace(/[.,;]+$/, '');
  const today = localDay(now);
  let date = null;
  let used = 1;
  const lower = first.toLowerCase();
  if (lower === 'сегодня') date = today;
  else if (lower === 'завтра') date = addDays(today, 1);
  else if (lower === 'послезавтра') date = addDays(today, 2);
  else if (lower === 'через') {
    const second = String(tokens[i + 1] ?? '').toLowerCase();
    const count = /^\d+$/.test(second) ? Number(second) : second.startsWith('недел') ? 1 : second.startsWith('день') ? 1 : null;
    const unit = /^\d+$/.test(second) ? String(tokens[i + 2] ?? '').toLowerCase() : second;
    if (count !== null && unit) {
      const days = unit.startsWith('недел') ? count * 7 : /^(день|дня|дней)/.test(unit) ? count : null;
      if (days !== null && days > 0 && days < 1000) { date = addDays(today, days); used = /^\d+$/.test(second) ? 3 : 2; }
    }
  } else if (weekdayOf(first) !== null) {
    const ahead = (weekdayOf(first) - now.getDay() + 7) % 7; // today counts: «^пт» on a Friday is today
    date = addDays(today, ahead);
  } else {
    const match = /^(\d{1,2})\.(\d{1,2})(?:\.(\d{2}|\d{4}))?$/.exec(first);
    if (match) {
      const day = Number(match[1]);
      const month = Number(match[2]);
      let year = match[3] ? (match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3])) : now.getFullYear();
      const real = (y) => { const probe = new Date(y, month - 1, day); return probe.getFullYear() === y && probe.getMonth() === month - 1 && probe.getDate() === day; };
      if (month >= 1 && month <= 12 && real(year)) {
        let found = `${year}-${pad(month)}-${pad(day)}`;
        if (!match[3] && found < today && real(year + 1)) { year += 1; found = `${year}-${pad(month)}-${pad(day)}`; } // a day that passed this year — next year
        date = found;
      }
    } else if (timeOf(first) && !tokens[i - 1]?.toLowerCase().startsWith('до')) return { date: today, time: timeOf(first), used: 1 }; // «^10:00» — today at 10:00
  }
  if (!date) return null;
  // «в 10:00» or «10:00» after the day.
  const next = tokens[i + used];
  if (String(next).toLowerCase() === 'в' && timeOf(tokens[i + used + 1])) return { date, time: timeOf(tokens[i + used + 1]), used: used + 2 };
  if (timeOf(next)) return { date, time: timeOf(next), used: used + 1 };
  return { date, time: null, used };
}

// The project a name means: the title in full, else its start; null if none. `projects` — [{ id, title }].
export function projectByName(projects, name) {
  // Spaces do not count: «#сайтклиента» is the project «Сайт клиента» (a sign cannot hold a space).
  const flat = (text) => String(text ?? '').toLowerCase().replace(/\s+/g, '');
  const wanted = flat(name);
  if (!wanted) return null;
  const list = projects.filter((project) => project.title);
  return list.find((project) => flat(project.title) === wanted) ?? list.find((project) => flat(project.title).startsWith(wanted)) ?? null;
}

// The line → { title, start: { date, time } | null, due, someday, priority (0–3), context (id | null), project (id | null),
// tags: [] } and, only when the words name them, `repeat`, `reminders`, `estimate_min`. `contexts` and `projects` are the lists
// names are looked up in; `off` — the kinds of dates in words the owner switched off (textdates.js), their words stay in the title.
export function parseQuick(text, { now = new Date(), contexts = [], projects = [], off = [] } = {}) {
  const tokens = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  const result = { title: '', start: null, due: null, someday: false, priority: 0, context: null, project: null, tags: [] };
  const kept = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (/^!{1,3}$/.test(token) || /^![123]$/.test(token)) { result.priority = token.length > 1 && /\d/.test(token[1]) ? Number(token[1]) : token.length; continue; }
    if (token === '~') { result.someday = true; continue; }
    if (token[0] === '^') {
      const list = token.length > 1 ? [token.slice(1), ...tokens.slice(i + 1)] : tokens.slice(i + 1);
      const found = readDate(list, 0, now);
      if (found) { result.start = { date: found.date, time: found.time }; i += (token.length > 1 ? found.used - 1 : found.used); continue; }
    }
    if (token[0] === '@' && token.length > 1) {
      const context = contextByName(contexts, token.slice(1).replace(/[.,;]+$/, ''));
      if (context) { result.context = context.id; continue; }
    }
    if (token[0] === '#' && token.length > 1) {
      const name = token.slice(1).replace(/[.,;]+$/, '');
      const project = projectByName(projects, name);
      if (project) { result.project = project.id; continue; }
      if (!result.tags.includes(name) && result.tags.length < 5) { result.tags.push(name); continue; }
    }
    if (token[0] === '&' && token.length > 1) {
      const name = token.slice(1).replace(/[.,;]+$/, '');
      if (!result.tags.includes(name) && result.tags.length < 5) { result.tags.push(name); continue; }
    }
    kept.push(token);
  }
  result.title = kept.join(' ');
  const found = wordDates(result, now).filter((item) => !off.includes(item.kind));
  if (found.length) {
    const change = foundChange(found, { start: result.start });
    result.title = titleWithout(result.title, found);
    if (change.start && !result.start) result.start = change.start;
    if (change.due) result.due = change.due;
    for (const key of ['repeat', 'reminders', 'estimate_min']) if (change[key]) result[key] = change[key];
  }
  return result;
}

// The dates in words a line would take besides its signs: a day set by `^` or «~» leaves no second start.
const wordDates = (parsed, now) => readDates(parsed.title, now).filter((item) => !(item.kind === 'start' && (parsed.start || parsed.someday)));
// The same for the chips over the input: every kind found, the switched off ones too.
export const quickFound = (text, lookup = {}) => wordDates(parseQuick(text, { ...lookup, off: ['start', 'due', 'remind', 'repeat', 'estimate'] }), lookup.now ?? new Date());

// What a parse sets, as quiet words for the sheet's line under the input: ['завтра 10:00', 'до 12.12', '@Телефон', …].
export function parsedWords(parsed, { contexts = [], projects = [], now = new Date() } = {}) {
  const words = [];
  const dayWord = (day) => (day === localDay(now) ? 'сегодня' : day === addDays(localDay(now), 1) ? 'завтра' : `${Number(day.slice(8))}.${day.slice(5, 7)}`);
  if (parsed.start) words.push(`${dayWord(parsed.start.date)}${parsed.start.time ? ` ${parsed.start.time}` : ''}`);
  if (parsed.someday) words.push('когда-нибудь');
  if (parsed.due) { const at = parsed.due.includes('T') ? new Date(parsed.due) : null; words.push(`до ${dayWord(dueDay(parsed))}${at ? ` ${pad(at.getHours())}:${pad(at.getMinutes())}` : ''}`); }
  if (parsed.priority) words.push('!'.repeat(parsed.priority));
  const context = contexts.find((item) => item.id === parsed.context);
  if (context) words.push(`@${context.title}`);
  const project = projects.find((item) => item.id === parsed.project);
  if (project) words.push(`#${project.title}`);
  for (const tag of parsed.tags) words.push(`&${tag}`);
  return words;
}

// The batch («Пакет», Doit.im): every line is a task with its own signs; a line that begins with a space, a tab or a dash
// is an item of the checklist of the task above it. → [{ line, items: [text] }]; empty lines and a lone dash are dropped.
export function parseBatch(text) {
  const entries = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const nested = /^(\s+|[-–•]\s+)/.test(raw);
    const line = raw.replace(/^(\s+|[-–•]\s+)/, '').trim();
    if (!line || line === '-') continue;
    if (nested && entries.length) entries.at(-1).items.push(line);
    else entries.push({ line, items: [] });
  }
  return entries;
}
