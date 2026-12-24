// Time, kilometres and money in plain words of a record → report lines, on the device (CONCEPT.md §2.14, owner 2026-12-24: «словами:
// полтора часа, 36 км»). `readRows` is sure when nothing measurable is left unread and it is clear whose money it is; then the AI is not
// asked, and it works offline and in the tasks app. Dates in the words are not measures. Pure: no DOM — tested in node.
import { readDates } from './textdates.js';
import { minutesText, moneyText, TIME, DISTANCE } from './works.js';

const N = '(\\d{1,4}(?:[.,]\\d{1,2})?)';
const START = '(?<![\\p{L}\\p{N}.,:/№-])';
const END = '(?![\\p{L}\\p{N}]|[.,]\\d)';
const HOURS = 'ч(?:ас(?:а|ов)?)?';
const MINUTES = 'мин(?:ут[уы]?)?';
const number = (text) => Number(String(text).replace(/\s/g, '').replace(',', '.'));
const CURRENCIES = [['PLN', 'zł|zl|зл(?:отых|отый|ых)?|pln'], ['BYN', 'byn|бел(?:орусских)?\\.? ?руб\\p{L}*|руб\\p{L}*|р'], ['EUR', 'eur|евро|€'], ['USD', 'usd|долл\\p{L}*|\\$']];
const MONEY = new RegExp(`${START}(\\d{1,3}(?: \\d{3})+|\\d{1,7})(?:[.,](\\d{1,2}))? ?(${CURRENCIES.map(([, words]) => words).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
const currencyOf = (word) => CURRENCIES.find(([, words]) => new RegExp(`^(?:${words})$`, 'iu').test(word))?.[0] ?? null;
// Whose money it is, by the words before the sum in its own clause.
const SPENT = /(?:потрат|купил|покуп|заплатил[аи]? за|стоил|расход|чек|за материал|на материал|обош)/iu;
const PAID = /(?:получил|взял|оплатил|заплатил|перев[её]л|перечисл|отдал[аи]? мне|аванс|предоплат|наличк)/iu;
const AGREED = /(?:договор|сошлись|за работу|цена|сторговал)/iu;

// The words a measure leaves behind: «ещё», «получил», a preposition at the end say nothing without their number.
const EMPTY = /^(?:(?:и|ещё|еще|ушло|заняло|получил[аи]?|потратил[аи]?|взял[аи]?|договорил\p{L}*|всего|итого|около|примерно|за|на|это|в|дорога|ехать|проехал[аи]?)\s*)+$/iu;
const tidy = (text) => text.split(/(?<=[,.;!?])\s+/u).filter((part) => !EMPTY.test(part.replace(/[,.;!?]+$/u, '').trim())).map((part) => part.replace(/\s+(?:за|на|по|в|около|и)(?=[,.;!?]?$)/iu, '')).join(' ').replace(/[\s,;–—-]+$/u, '').trim();

// → { rows: [{ kind: 'work' | 'trip' | 'expense' | 'payment' | 'deal', qty?, unit?, cost?, price?, currency? }], rest, sure }; `rest` — the words without the measures.
export function readRows(text, now = new Date()) {
  let left = String(text ?? '').replace(/[\s ]/g, ' ');
  // Days, terms and reminders are not work; «займёт 2 часа» is a guess, «на 2 часа» may be the time spent.
  for (const item of readDates(left, now)) if (item.kind !== 'estimate' || /займ/iu.test(left.slice(item.from, item.to))) left = left.slice(0, item.from) + ' '.repeat(item.to - item.from) + left.slice(item.to);
  const rows = [];
  const cut = (match) => { left = left.slice(0, match.index) + '\u0001'.padEnd(match[0].length, ' ') + left.slice(match.index + match[0].length); };
  const each = (source, make) => { for (;;) { const match = new RegExp(`${START}${source}${END}`, 'iu').exec(left); if (!match) return; const row = make(match); if (row) rows.push(row); cut(match); } };
  each('полчаса', () => ({ kind: 'work', qty: 30, unit: TIME }));
  each(`полтора ${HOURS}`, () => ({ kind: 'work', qty: 90, unit: TIME }));
  each(`${N} ?${HOURS}(?: ?(?:и )?(\\d{1,2}) ?${MINUTES})?`, (match) => ({ kind: 'work', qty: Math.round(number(match[1]) * 60 + Number(match[2] ?? 0)), unit: TIME }));
  each(`${N} ?${MINUTES}`, (match) => ({ kind: 'work', qty: Math.round(number(match[1])), unit: TIME }));
  each(`(?:один )?час${END}(?! (?:дня|ночи))`, (match) => (/(?:^|[^\p{L}])(?:за|на|около|примерно|целый|потратил[аи]?|ушёл|ушел|работал[аи]?)(?: (?:на )?это)?\s*$/iu.test(left.slice(0, match.index)) ? { kind: 'work', qty: 60, unit: TIME } : null));
  each(`${N} ?(?:км|километр(?:а|ов)?)`, (match) => ({ kind: 'trip', qty: number(match[1]), unit: DISTANCE }));
  let unclear = false;
  for (const match of [...left.matchAll(MONEY)]) {
    const sum = number(`${match[1].replace(/ /g, '')}${match[2] ? `.${match[2]}` : ''}`);
    const clause = left.slice(0, match.index).split(/[,.;!?\n]| а | но /u).at(-1);
    const currency = currencyOf(match[3]);
    if (AGREED.test(clause)) rows.push({ kind: 'deal', price: sum, currency });
    else if (SPENT.test(clause)) rows.push({ kind: 'expense', cost: sum, currency });
    else if (PAID.test(clause)) rows.push({ kind: 'payment', price: sum, currency });
    else { unclear = true; continue; }
    cut(match);
  }
  const rest = tidy(left.replace(/\u0001/g, ' ').replace(/\s+/g, ' ').replace(/ ([,.;])/g, '$1').replace(/([,.;])(?:\s*[,.;])+/g, '$1').replace(/^[\s,.;–—-]+|[\s,;–—-]+$/g, '').trim());
  const several = (kind) => rows.filter((row) => row.kind === kind).length > 1;
  const sure = rows.length > 0 && !unclear && !/\d/.test(rest) && !several('work') && !several('expense') && !several('deal');
  return { rows: rows.filter((row) => (row.qty ?? row.cost ?? row.price) > 0), rest, sure };
}

// The rows as report lines pointing at their record. `types` — the active types: a row whose type was put away is written without one.
export function linesOfWords(read, { id, at, said, types, newId, note = null }) {
  const words = read.rest.slice(0, 200);
  return read.rows.map((row, index) => {
    const type = types.find((item) => item.key === row.kind && item.status !== 'archived') ?? null;
    const own = row.kind === 'work' || row.kind === 'expense' ? words : '';
    const { kind: _kind, ...values } = row;
    return { id: newId(index, id), at, type: type?.id ?? null, text: own || type?.title || { work: 'Работа', trip: 'Поездка', expense: 'Расход', payment: 'Оплата', deal: 'Договорённость' }[row.kind], act: Boolean(type?.act), ...values, said: said.slice(0, 1000), ...(note ? { note } : {}) };
  });
}

// Words said to be work (workswire.js `record`): the same lines with no comment beside them, so what is left of the words stands in the
// first one; no measure in them — one line of work.
export function linesOfWork(read, ctx) {
  const lines = linesOfWords(read, ctx);
  if (!lines.length) {
    const type = ctx.types.find((item) => item.key === 'work' && item.status !== 'archived') ?? null;
    return [{ id: ctx.newId(0, ctx.id), at: ctx.at, type: type?.id ?? null, text: ctx.said.slice(0, 1000), act: Boolean(type?.act), said: ctx.said.slice(0, 1000) }];
  }
  const words = read.rest.slice(0, 200);
  return !words || lines.some((line) => line.text === words) ? lines : lines.map((line, index) => (index ? line : { ...line, text: words }));
}

// The chip of a row while it is written: «Время: 1 ч 30 мин», «Поездка: 36 км», «Расход: 40 PLN».
const TITLES = { work: 'Время', trip: 'Поездка', expense: 'Расход', payment: 'Оплата', deal: 'Договорились' };
export const rowWords = (row) => `${TITLES[row.kind]}: ${row.unit === TIME ? minutesText(row.qty) : row.unit === DISTANCE ? `${String(row.qty).replace('.', ',')} км` : moneyText(row.cost ?? row.price, row.currency)}`;
