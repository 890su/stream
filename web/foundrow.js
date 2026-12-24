// Dates found in plain words, as chips (owner, 2026-12-24; textdates.js reads them). A new task: the chips over the input say what
// will be set, a tap switches one off and its words stay in the title (`foundRow`, `setupFoundRow` — the composer's input).
// Words already written — a comment, a message, the description — only offer: a chip sets the date, × puts it away on this
// device (`offersOf`, pure; `offerRow`).
import { icon } from './icons.js';
import { localDay } from './boxes.js';
import { readDates, foundWords } from './textdates.js';

const button = (className, label, onClick) => { const node = document.createElement('button'); node.type = 'button'; node.className = className; node.onclick = onClick; if (label) node.setAttribute('aria-label', label); return node; };

// `off` — a Set of kinds switched off; `onToggle(kind)`.
export function foundRow(found, { off, onToggle, now = new Date() }) {
  const row = document.createElement('div');
  row.className = 'found-dates';
  for (const item of found) {
    const { icon: name, text } = foundWords(item, now);
    const node = button(`found-date${off.has(item.kind) ? ' off' : ''}`, off.has(item.kind) ? `${text}: не ставить, вернуть` : `${text}: не ставить`, () => onToggle(item.kind));
    node.setAttribute('aria-pressed', String(!off.has(item.kind)));
    node.append(icon(name, 'chip-icon'), text);
    row.append(node);
  }
  return row;
}

// The chips over the composer's input: while it makes a task (`active()`) — the dates `read(text)` finds; while it writes a record of an
// open task (`recording()`) — what of it will become report lines, `measures(text)` → words.
export function setupFoundRow({ active, read, recording = () => false, measures = () => [] }) {
  const input = document.querySelector('#message');
  const host = document.createElement('div');
  host.className = 'found-dates-host';
  host.hidden = true;
  document.querySelector('#composer').before(host);
  const off = new Set();
  const draw = () => {
    if (!input.value.trim()) off.clear();
    const lines = recording() && input.value.trim() ? measures(input.value) : [];
    if (lines.length) {
      const row = document.createElement('div');
      row.className = 'found-dates';
      row.append(...lines.map((text) => { const chip = document.createElement('span'); chip.className = 'found-date measure'; chip.append(icon('chart', 'chip-icon'), text); return chip; }));
      host.hidden = false;
      host.replaceChildren(row);
      return;
    }
    const found = active() && input.value.trim() ? read(input.value) : [];
    host.hidden = !found.length;
    host.replaceChildren(...(found.length ? [foundRow(found, { off, onToggle: (kind) => { if (off.has(kind)) off.delete(kind); else off.add(kind); draw(); } })] : []));
  };
  host.addEventListener('pointerdown', (event) => event.preventDefault()); // the keyboard stays
  input.addEventListener('input', draw);
  document.addEventListener('composer:sent', () => { off.clear(); draw(); });
  return { draw, off: () => [...off] };
}

const KEY = 'stream.datesOff';
const putAway = () => { try { return new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]')); } catch { return new Set(); } };
function putOff(key) { try { localStorage.setItem(KEY, JSON.stringify([...putAway(), key].slice(-300))); } catch { /* storage may be blocked */ } }

// What a written text offers to a task: a start, a term, a reminder still ahead that the task does not have. `at` — when it was
// written: «завтра» is the day after that. A row («каждый…») and a length are what was said about the work, not offered.
export function offersOf(text, at, task, { now = new Date(), away = new Set(), key = '' } = {}) {
  const today = localDay(now);
  return readDates(text, new Date(at)).filter((item) => {
    if (away.has(`${key}|${item.kind}`)) return false;
    if (item.kind === 'start') return item.date >= today && (task.start?.date !== item.date || (item.time && task.start?.time !== item.time)) && String(task.due ?? '').slice(0, 10) !== item.date;
    if (item.kind === 'due') return !task.given && localDay(item.due.includes('T') ? new Date(item.due) : new Date(`${item.due}T12:00:00`)) >= today && task.due !== item.due;
    return item.kind === 'remind' && Boolean(item.at) && Date.parse(item.at) > now.getTime() && !(task.reminders ?? []).some((other) => other.at === item.at);
  });
}

// The chips under a written text; null — nothing to offer. `onPick(found item)` sets it, `redraw()` after ×.
export function offerRow(text, at, task, key, { onPick, redraw, now = new Date() }) {
  if (!text || ['done', 'cancelled'].includes(task.status)) return null;
  const offers = offersOf(text, at, task, { now, away: putAway(), key });
  if (!offers.length) return null;
  const row = document.createElement('div');
  row.className = 'found-dates offers';
  const pick = (item) => { putOff(`${key}|${item.kind}`); onPick(item); };
  for (const item of offers) {
    const { icon: name, text: words } = foundWords(item, now);
    const node = button('found-date offer', `Поставить: ${words}`, () => pick(item));
    node.append(icon(name, 'chip-icon'), words);
    row.append(node);
    if (item.kind === 'start' && !task.given && !offers.some((other) => other.kind === 'due')) {
      const due = item.time ? new Date(`${item.date}T${item.time}:00`).toISOString() : item.date;
      const term = button('found-date offer plain', `Это срок: ${foundWords({ kind: 'due', due }, now).text}`, () => { putOff(`${key}|start`); onPick({ kind: 'due', due }); });
      term.append('это срок');
      row.append(term);
    }
  }
  const drop = button('found-date offer plain', 'Не предлагать', () => { for (const item of offers) putOff(`${key}|${item.kind}`); redraw(); });
  drop.append('×');
  row.append(drop);
  return row;
}
