// The open chat's task in the right panel (owner, 2026-12-30, docs/plans/2026-12-30-chat-task-panel-design.md): a card edited in place,
// like Doit.im — the time fields as a strip of icons, the others as lines, the contacts as tiles with their channel and roles, the subtasks, «Ход работы» and the report; no conversation (the
// centre has it). `chatRows` is pure, tested in node; taskdetails.js gives `chatCard` the parts it already draws.
import { icon } from './icons.js';
import { element, button } from './dom.js';

// The time fields are one strip of icons (owner, 2026-12-30): an empty one is its icon only, a set one its icon lit with a plaque of
// the value. The project is always a line; the rare fields a line with a value, empty ones words of «Ещё». `who`, `people` and
// `note` have sections of their own (the people, the description under the title).
const WHEN = ['start', 'due', 'remind', 'repeat', 'estimate'];
const RARE = ['kind', 'context', 'tags', 'priority', 'client'];

// chips (cardfields.js fieldChips) → { when, lines, more }.
export function chatRows(chips) {
  const byKey = new Map(chips.map((chip) => [chip.key, chip]));
  const offered = (chip) => chip && !(chip.fixed && chip.empty);
  const pick = (keys) => keys.map((key) => byKey.get(key)).filter(offered);
  const rare = pick(RARE);
  return { when: pick(WHEN), lines: [...pick(['project']), ...rare.filter((chip) => !chip.empty)], more: rare.filter((chip) => chip.empty) };
}

// The strip: a tap on an icon or a plaque opens that field (fieldsheet.js).
function whenStrip(chips, onField) {
  const strip = element('div', 'chat-card-when');
  for (const chip of chips) {
    const text = chip.key === 'due' ? chip.text.replace(/^срок /, 'до ') : chip.text; // the flag says «срок»: «до завтра»
    const className = `chat-when${chip.empty ? ' empty' : ' set'}${chip.late ? ' late' : ''}`;
    // A fixed value (a closed task's time, a given task's due — its keeper's) is shown, not offered (review 2026-12-30).
    const node = chip.fixed ? element('span', `${className} fixed`) : button(className, '', () => onField(chip.key), chip.empty ? chip.title : `${chip.title}: ${chip.text}`);
    node.title = chip.empty ? chip.title : `${chip.title}: ${chip.text}`;
    node.append(icon(chip.icon, 'ui-icon'));
    if (!chip.empty) node.append(element('span', 'chat-when-text', text));
    strip.append(node);
  }
  return strip;
}

// A field as a line, as in Doit.im: its icon, its name, the value or «—»; a tap opens the field.
function fieldLine(chip, onField) {
  const className = `task-cut-line${chip.empty ? ' empty' : ''}${chip.late ? ' late' : ''}`;
  const line = chip.fixed ? element('div', `${className} fixed`) : button(className, '', () => onField(chip.key), `${chip.title}: ${chip.empty ? 'не задано' : chip.text}`);
  line.append(icon(chip.icon, 'ui-icon'), element('span', 'task-cut-key', chip.title), element('span', 'task-cut-value', chip.empty ? '—' : chip.text));
  return line;
}

function section(className, title, nodes) {
  const box = element('section', `chat-card-sec ${className}`.trim());
  if (title) box.append(element('h3', 'task-part-title', title)); // as «Подзадачи» and «Ход работы» name themselves
  box.append(...nodes.filter(Boolean));
  return box;
}

// The card's body under its head: `top` — what waits on top (the parent, the stages, «Принять», the order), `chips` — fieldChips,
// `people` — the people's tiles (participants.js participantsBlock) or null, `onAdd(anchor)` — the person-plus, `subtasks`, `feed` — «Ход работы»,
// `rest` — the closing report and «Результат», `links` — a call and a map, or null.
export function chatCard(task, { top = [], chips, onField, people = null, onAdd = null, subtasks = null, feed = null, rest = [], links = null }) {
  const body = element('div', 'card-tab-body chat-card-body');
  const { when, lines, more } = chatRows(chips);
  const fields = [when.length ? whenStrip(when, onField) : null, ...lines.map((chip) => fieldLine(chip, onField))];
  if (more.length) {
    const row = element('div', 'chat-card-more');
    row.append(element('span', '', 'Ещё:'));
    for (const chip of more) row.append(button('link-button', chip.title.toLowerCase(), () => onField(chip.key), `Задать: ${chip.title}`));
    fields.push(row);
  }
  body.append(...top, section('chat-card-fields', '', fields));
  if (links) body.append(links);
  if (people) {
    // «Контакты» (owner, 2026-12-30): the same tiles as elsewhere, row after row; the person with a plus at the right of the heading.
    const head = element('div', 'chat-card-head');
    head.append(element('h3', 'task-part-title', 'Контакты'));
    if (onAdd) {
      const add = button('icon-button person-add-icon', '', (event) => onAdd(event.currentTarget), 'Добавить контакт');
      add.title = 'Добавить контакт';
      add.append(icon('person-add', 'ui-icon'));
      head.append(add);
    }
    body.append(section('chat-card-people', '', [head, people]));
  }
  if (subtasks) body.append(section('chat-card-steps', '', [subtasks]));
  if (feed) body.append(section('chat-card-feed', '', [feed]));
  body.append(...rest);
  return body;
}
