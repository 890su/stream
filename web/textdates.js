// Dates, terms, reminders, repeats and an estimate in plain Russian words (CONCEPT.md §2.12, owner 2026-12-24: «если в задаче
// есть текст даты, срока или времени, то это используется»). Read on the device, no AI. `readDates` finds them, `titleWithout`
// takes them out of a title, `foundChange` makes the task's change, `foundWords` says it. Where a date is likely about
// something else (an invoice «от 12.12», a sum, a version) nothing is found. Pure: no DOM — tested in node.
//   found: { kind: 'start', date, time } | { kind: 'due', due } | { kind: 'remind', at | before_min } |
//     { kind: 'repeat', repeat, date, time } | { kind: 'estimate', min }, each with `from`, `to` — its place in the text.
import { localDay, addDays } from './boxes.js';
import { repeatWords } from './repeats.js';

const pad = (n) => String(n).padStart(2, '0');
const L = '\\p{L}\\p{N}';
const B = `(?<![${L}./:№^-])`;
const E = `(?![${L}]|[./:]\\d|-\\p{L})`;
const re = (source) => new RegExp(`${B}${source}${E}`, 'iu');
const WEEK = [['воскресень(?:е|я|ю|ем)', 'вс'], ['понедельник(?:а|у|ом|е)?', 'пн'], ['вторник(?:а|у|ом|е)?', 'вт'], ['сред(?:а|у|ы|е|ой)', 'ср'], ['четверг(?:а|у|ом|е)?', 'чт'], ['пятниц(?:а|у|ы|е|ей)', 'пт'], ['суббот(?:а|у|ы|е|ой)', 'сб']];
const WEEKDAY = `(?:${WEEK.flat().join('|')})`;
const MONTHS = ['январ', 'феврал', 'март', 'апрел', 'ма[йя]', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр'];
const MONTH = `(?:${MONTHS.map((stem) => (stem.startsWith('ма[') ? stem : `${stem}[ьяа]?`)).join('|')})`;
const DAY = `(?:сегодня|завтра|послезавтра|через (?:\\d{1,3} )?(?:день|дня|дней|недел[юи]|недель|месяц(?:а|ев)?)|(?:на )?следующей неделе|(?:на )?выходных|(?:(?:в|во|на) )?(?:следующ(?:ий|ую|ее) )?${WEEKDAY}|\\d{1,2}\\.\\d{1,2}(?:\\.(?:20)?\\d{2})?|\\d{1,2} ${MONTH}(?: 20\\d{2})?)`;
const CLOCK = '(?:[01]?\\d|2[0-3])(?::[0-5]\\d)?(?: час(?:а|ов)?)?(?: (?:утра|дня|вечера|ночи))?';
const NOT_A_DATE = /(?:^|[^\p{L}])(?:от|за|№|версия|верс\.|v)\s*$/iu; // before «12.12»: an invoice, a period, a version
const UNIT = /^\s*(?:zł|zl|зл|pln|byn|usd|eur|евро|руб|бел|€|\$|%|км|м|мм|см|кг|г|л|ч|час\p{L}*|мин\p{L}*|шт|gb|гб|мб)(?![\p{L}])/iu;

// «завтра», «в пятницу», «5.01», «через 2 недели» → a day, or null.
function dayOf(words, now) {
  const text = words.toLowerCase().replace(/^(?:в|во|на|к|ко) /u, '');
  const today = localDay(now);
  if (text === 'сегодня') return today;
  if (text === 'завтра') return addDays(today, 1);
  if (text === 'послезавтра') return addDays(today, 2);
  if (text === 'следующей неделе') return addDays(today, ((1 - now.getDay() + 7) % 7) || 7);
  if (text === 'выходных') return addDays(today, (6 - now.getDay() + 7) % 7);
  let match = /^через (?:(\d+) )?(\p{L}+)$/u.exec(text);
  if (match) {
    const n = Number(match[1] ?? 1);
    if (n < 1) return null;
    if (match[2].startsWith('месяц')) { const at = new Date(now.getFullYear(), now.getMonth() + n, 1); const last = new Date(at.getFullYear(), at.getMonth() + 1, 0).getDate(); at.setDate(Math.min(now.getDate(), last)); return localDay(at); }
    return addDays(today, n * (match[2].startsWith('недел') ? 7 : 1));
  }
  match = /^(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?$/.exec(text);
  const named = match ? null : /^(\d{1,2}) (\p{L}+)(?: (\d{4}))?$/u.exec(text);
  if (match || named) {
    const date = Number((match ?? named)[1]);
    const month = match ? Number(match[2]) : MONTHS.findIndex((stem) => new RegExp(`^${stem}`, 'u').test(named[2])) + 1;
    const given = (match ?? named)[3];
    const real = (year) => { const probe = new Date(year, month - 1, date); return month >= 1 && probe.getMonth() === month - 1 && probe.getDate() === date; };
    const day = (year) => `${year}-${pad(month)}-${pad(date)}`;
    const year = given ? Number(given.length === 2 ? `20${given}` : given) : now.getFullYear();
    if (month > 12) return null;
    if (given) return real(year) ? day(year) : null;
    if (real(year) && day(year) >= today) return day(year);
    return real(year + 1) ? day(year + 1) : null; // a day that passed this year — next year
  }
  const next = /^следующ\p{L}+ /u.test(text);
  const name = text.replace(/^следующ\p{L}+ /u, '');
  const index = WEEK.findIndex((forms) => forms.some((form) => new RegExp(`^${form}$`, 'u').test(name)));
  if (index < 0) return null;
  const ahead = (index - now.getDay() + 7) % 7; // today counts
  return addDays(today, next ? ahead + (ahead === 0 || (now.getDay() || 7) < (index || 7) ? 7 : 0) : ahead);
}

// «15:00», «9 утра», «7 вечера», «16» → 'HH:MM', or null.
function timeOf(words) {
  const match = /^(\d{1,2})(?::(\d{2}))?(?: час\p{L}*)?(?: (утра|дня|вечера|ночи))?$/iu.exec(words ?? '');
  if (!match) return null;
  let hour = Number(match[1]);
  if (['дня', 'вечера'].includes(match[3]) && hour < 12) hour += 12;
  if (match[3] === 'ночи' && hour === 12) hour = 0;
  return hour < 24 ? `${pad(hour)}:${match[2] ?? '00'}` : null;
}
// A bare «в 9» is an hour only when what follows does not count things: «в 9 оплатить», not «в 2 магазина».
function bareHour(words, rest) {
  if (/[:\p{L}]/u.test(words)) return true;
  const next = /^\s+(\p{L}+)/u.exec(rest)?.[1]?.toLowerCase();
  if (!next || /(?:ть|ти|чь|ться)$/u.test(next)) return true;
  return Number(words) >= 7 && !/(?:а|я|и|ы|ов|ев|ей|ек|ок)$/u.test(next);
}

const minutesOf = (count, unit) => Math.round((count === undefined ? 1 : /^полтора$/iu.test(count) ? 1.5 : Number(String(count).replace(',', '.'))) * (/^ч/iu.test(unit) ? 60 : /^д/iu.test(unit) ? 1440 : 1));
const moment = (date, time) => new Date(`${date}T${time}:00`).toISOString();

export function readDates(text, now = new Date()) {
  let left = String(text ?? '').replace(/[\s ]/g, ' '); // same length: places hold
  const found = [];
  const clock = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const today = localDay(now);
  // One reading: `make(match, rest)` → what it means, or null; `end` may shorten what is taken.
  const take = (source, make) => {
    const match = re(source).exec(left);
    if (!match) return false;
    const made = make(match, left.slice(match.index + match[0].length));
    if (!made) return false;
    const { cut = 0, ...item } = made;
    const from = match.index;
    const to = from + match[0].length - cut;
    found.push({ ...item, from, to });
    left = left.slice(0, from) + ' '.repeat(to - from) + left.slice(to);
    return true;
  };
  const soon = (time) => (time && time <= clock ? addDays(today, 1) : today); // an hour that passed is tomorrow's
  const AT = ` ?(?:,? ?(?:в|к|с) (${CLOCK})|,? ([01]?\\d:[0-5]\\d|2[0-3]:[0-5]\\d))`;
  // The hour after a day: { time, cut } — a number that counts things is given back to the text.
  const hour = (match, a, rest) => {
    const words = match[a] ?? match[a + 1];
    if (!words) return { time: null, cut: 0 };
    if (bareHour(words, rest)) return { time: timeOf(words), cut: 0 };
    return { time: null, cut: match[0].length - match[0].search(new RegExp(` ?,? ?(?:в|к|с) ${words}$`, 'iu')) };
  };
  const plainDate = (match, words, rest) => !/^\d{1,2}\.\d/.test(words) || (!NOT_A_DATE.test(left.slice(0, match.index)) && !UNIT.test(rest));

  // Repeats: «каждый понедельник в 9», «по будням», «каждые 2 недели», «ежемесячно».
  const rule = (words) => {
    const text = words.toLowerCase();
    if (/будн|рабоч/u.test(text)) return { every: 'week', n: 1, days: [1, 2, 3, 4, 5] };
    const n = Number(/\d+/.exec(text)?.[0] ?? 1);
    if (/ежедневно|д(?:ень|ня|ней)/u.test(text)) return { every: 'day', n };
    if (/месяц|ежемес/u.test(text)) return { every: 'month', n };
    if (/год|лет/u.test(text)) return { every: 'year', n };
    const index = ['воскресен', 'понедельник', 'вторник', 'сред', 'четверг', 'пятниц', 'суббот'].findIndex((stem) => text.includes(stem));
    if (index >= 0) return { every: 'week', n: 1, days: [index || 7] };
    return /недел/u.test(text) ? { every: 'week', n } : null;
  };
  const REPEAT = `(?:кажд(?:ый|ую|ое|ые) (?:\\d{1,2} )?(?:день|дня|дней|будн\\p{L}+|рабочий день|недел[юи]|недель|месяц(?:а|ев)?|год|года|лет|${WEEKDAY})|по (?:будням|рабочим дням|понедельникам|вторникам|средам|четвергам|пятницам|субботам|воскресеньям)|ежедневно|еженедельно|ежемесячно|ежегодно)`;
  take(`(${REPEAT})(?:${AT})?`, (match, rest) => {
    const repeat = rule(match[1]);
    if (!repeat || repeat.n < 1 || repeat.n > 99) return null;
    const { time, cut } = hour(match, 2, rest);
    let date = soon(time);
    if (repeat.days) while (!repeat.days.includes(new Date(`${date}T12:00:00`).getDay() || 7)) date = addDays(date, 1);
    return { kind: 'repeat', repeat, date, time, cut };
  });

  // Reminders: «напомни за час», «напомни завтра в 9», «напомнить в 18:00».
  const REMIND = 'напомни(?:ть|те)?(?: мне)?';
  if (!take(`${REMIND} за (?:(\\d{1,3}|полтора) )?(минут[уы]?|мин|час(?:а|ов)?|день|дня|дней)`, (match) => {
    const min = minutesOf(match[1], match[2]);
    return min > 0 && min <= 43_200 ? { kind: 'remind', before_min: min } : null;
  })) {
    take(`${REMIND} (${DAY})(?:${AT})?`, (match, rest) => {
      const date = dayOf(match[1], now);
      if (!date || !plainDate(match, match[1], rest)) return null;
      const { time, cut } = hour(match, 2, rest);
      return { kind: 'remind', at: moment(date, time ?? '09:00'), cut };
    }) || take(`${REMIND}${AT}`, (match, rest) => {
      const { time } = hour(match, 1, rest);
      return time ? { kind: 'remind', at: moment(soon(time), time) } : null;
    }) || take(`${REMIND} через (?:(\\d{1,3}|полтора) )?(минут[уы]?|мин|час(?:а|ов)?)`, (match) => ({ kind: 'remind', at: new Date(now.getTime() + minutesOf(match[1], match[2]) * 60_000).toISOString() }));
  }

  // «завтра с 10 до 12»: the start and how long.
  const ranged = take(`(${DAY}) с (${CLOCK}) до (${CLOCK})`, (match) => {
    const date = dayOf(match[1], now);
    const [a, b] = [timeOf(match[2]), timeOf(match[3])];
    if (!date || !a || !b || b <= a) return null;
    const min = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    return { kind: 'start', date, time: a, estimate: min(b) - min(a) };
  });

  // The term: «до пятницы», «не позже 5.01», «к среде», «срок 30.12 18:00», «до 18:00».
  const BY = '(?:до|не позже|не позднее|к|ко|крайний срок|срок(?: до)?|дедлайн)';
  take(`${BY} (${DAY})(?:${AT})?`, (match, rest) => {
    const date = dayOf(match[1], now);
    if (!date || !plainDate({ index: match.index }, match[1], rest)) return null;
    const { time, cut } = hour(match, 2, rest);
    return { kind: 'due', due: time ? moment(date, time) : date, cut };
  }) || take(`${BY} конца (дня|недели|месяца)`, (match) => {
    const unit = match[1].toLowerCase();
    const day = unit === 'дня' ? today : unit === 'недели' ? addDays(today, (7 - now.getDay()) % 7) : localDay(new Date(now.getFullYear(), now.getMonth() + 1, 0));
    return { kind: 'due', due: day };
  }) || take(`(?:до|не позже|не позднее) (\\d{1,2}:[0-5]\\d)`, (match) => { const time = timeOf(match[1]); return time ? { kind: 'due', due: moment(soon(time), time) } : null; });

  // How long: «на 2 часа», «займёт полтора часа», «на полчаса».
  take('(?:на|займ[её]т) (?:(полчаса)|(?:(\\d{1,3}(?:[.,]\\d)?|полтора) )?(час(?:а|ов)?|ч|минут[уы]?|мин))', (match) => {
    const min = match[1] ? 30 : minutesOf(match[2], match[3]);
    return min >= 1 && min <= 6000 ? { kind: 'estimate', min } : null;
  });

  // When to take it on: a day with or without an hour, «через 2 часа», a bare «в 15:00».
  if (!ranged) {
    take(`(${DAY})(?:${AT})?`, (match, rest) => {
      const date = dayOf(match[1], now);
      if (!date || !plainDate(match, match[1], rest)) return null;
      const { time, cut } = hour(match, 2, rest);
      return { kind: 'start', date, time, cut };
    }) || take('через (?:(\\d{1,3}|полтора) )?(минут[уы]?|мин|час(?:а|ов)?)', (match) => {
      const at = new Date(now.getTime() + minutesOf(match[1], match[2]) * 60_000);
      return { kind: 'start', date: localDay(at), time: `${pad(at.getHours())}:${pad(at.getMinutes())}` };
    }) || take('(?:в|к|с) (\\d{1,2}:[0-5]\\d|\\d{1,2}(?: час(?:а|ов)?)? (?:утра|вечера))', (match) => {
      const time = timeOf(match[1]);
      return time ? { kind: 'start', date: soon(time), time } : null;
    });
  }
  // «каждый понедельник … в 9:00»: the hour belongs to the row, its first day stays the row's.
  const row = found.find((item) => item.kind === 'repeat');
  const start = found.find((item) => item.kind === 'start');
  if (row && start && !row.time && start.time && row.repeat.days && !row.repeat.days.includes(new Date(`${start.date}T12:00:00`).getDay() || 7)) start.date = row.date;
  // «за час» needs something to count from.
  const dated = found.some((item) => ['start', 'due', 'repeat'].includes(item.kind));
  return found.filter((item) => item.kind !== 'remind' || item.at || dated).sort((a, b) => a.from - b.from);
}

// The text without the words of `found`; the whole text when nothing else is left.
export function titleWithout(text, found) {
  const source = String(text ?? '');
  let title = '';
  let at = 0;
  for (const item of [...found].sort((a, b) => a.from - b.from)) { title += `${source.slice(at, item.from)} `; at = Math.max(at, item.to); }
  title = (title + source.slice(at)).replace(/\s+/g, ' ').replace(/ ([,.;!?])/g, '$1').replace(/([,;])(?:\s*[,;.])+/g, '$1').replace(/^[\s,;.–—-]+|[\s,;–—-]+$/g, '').trim();
  if (!/[\p{L}\p{N}]/u.test(title)) return source.trim();
  return found.length && /^[\p{Lu}\d]/u.test(source.trim()) ? title[0].toUpperCase() + title.slice(1) : title;
}

const newId = () => crypto.randomUUID().slice(0, 8);
// The task's change for what was found; `task` — what it has already (reminders are added to, five at most).
export function foundChange(found, task = {}) {
  const change = {};
  for (const item of found) {
    if (item.kind === 'repeat') { change.repeat = item.repeat; change.start ??= { date: item.date, time: item.time ?? null }; }
    if (item.kind === 'start') { change.start = { date: item.date, time: item.time ?? null }; if (item.estimate) change.estimate_min = item.estimate; }
    if (item.kind === 'due') change.due = item.due;
    if (item.kind === 'estimate') change.estimate_min = item.min;
  }
  if (change.start && task.someday) change.someday = false;
  const reminders = found.filter((item) => item.kind === 'remind').map((item) => (item.at ? { id: newId(), at: item.at }
    : { id: newId(), before_min: item.before_min, of: change.start || (task.start && !change.due) ? 'start' : 'due' }));
  if (reminders.length) change.reminders = [...(task.reminders ?? []), ...reminders].slice(0, 5);
  return change;
}

const lengthWords = (min) => (min < 60 ? `${min} мин` : `${Math.floor(min / 60)} ч${min % 60 ? ` ${min % 60} мин` : ''}`);
const FOUND_ICONS = { start: 'date', due: 'flag', remind: 'bell', repeat: 'repeat', estimate: 'clock' };
// { icon, text }: «в календарь: завтра 15:00», «начать пт 8.01», «срок завтра», «напомнить за 1 ч».
export function foundWords(item, now = new Date()) {
  const today = localDay(now);
  const day = (date) => (date === today ? 'сегодня' : date === addDays(today, 1) ? 'завтра' : `${['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'][new Date(`${date}T12:00:00`).getDay()]} ${Number(date.slice(8))}.${date.slice(5, 7)}`);
  const at = (iso) => { const time = new Date(iso); return `${day(localDay(time))} ${pad(time.getHours())}:${pad(time.getMinutes())}`; };
  const text = item.kind === 'start' ? `${item.time ? 'в календарь' : 'начать'}: ${day(item.date)}${item.time ? ` ${item.time}` : ''}${item.estimate ? `, ${lengthWords(item.estimate)}` : ''}`
    : item.kind === 'due' ? `срок: ${item.due.includes('T') ? at(item.due) : day(item.due)}`
      : item.kind === 'remind' ? `напомнить ${item.at ? at(item.at) : `за ${item.before_min === 1440 ? 'день' : lengthWords(item.before_min)}`}`
        : item.kind === 'repeat' ? `${repeatWords(item.repeat).toLowerCase()}${item.time ? ` в ${item.time}` : ''}` : `займёт ${lengthWords(item.min)}`;
  return { icon: FOUND_ICONS[item.kind], text };
}
