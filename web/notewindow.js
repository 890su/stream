// The note window (CONCEPT.md §2.13): the text, the tags, the links — a chat, people, counterparties, open tasks —
// and the reminder of one note; «Сохранить» / «Отмена», «Удалить» for a note already written. A new note starts from
// what it was opened over (the typed text, the open chat or task). Nothing is written before «Сохранить».
// noteSeed, noteTargets, withTarget, withoutTarget, draftLinks and finished carry no DOM.
import { has } from './features.js';
import { backStack } from './backclose.js';
import { setIcon } from './icons.js';
import { draftOf, isNote, noteEntries } from './notes.js';
import { makeCorrection } from './shared.js';
import { snoozeMenu } from './snooze.js';
import { normalizeTag, typedTags } from './suggest.js';
import { isOpen } from './taskfold.js';

const KINDS = { chat: { icon: 'chat', word: 'чат' }, person: { icon: 'person', word: 'человек' },
  counterparty: { icon: 'group', word: 'контрагент' }, task: { icon: 'task', word: 'задача' } };
const TAG = /^#[\p{L}0-9_-]{1,29}$/u;

// The message a note hung on a chat points at: the chat's latest one that is not itself a note.
const anchorOf = (conversation) => {
  const live = (conversation?.views ?? []).filter((view) => !view.deleted);
  return (live.findLast((view) => !isNote(view)) ?? live.at(-1))?.id ?? null;
};
const chats = (conversations) => conversations.filter((item) => item.key !== 'me' && !item.key.startsWith('task:') && anchorOf(item));
const openTasks = (tasks) => tasks.filter((task) => isOpen(task) && !task.trashed);
const livePeople = (people) => people.filter((item) => item.status !== 'deleted');
const liveCounterparties = (items) => items.filter((item) => item.status !== 'deleted' && item.status !== 'archived');

const FIELD = { person: 'people', counterparty: 'counterparties', task: 'tasks' };

export function withTarget(draft, { kind, id }, { conversations = [] } = {}) {
  if (kind === 'chat') {
    const last = anchorOf(conversations.find((item) => item.key === id));
    return last ? { ...draft, chat: { key: id, last } } : draft;
  }
  const field = FIELD[kind];
  return draft[field].includes(id) ? draft : { ...draft, [field]: [...draft[field], id] };
}

export function withoutTarget(draft, { kind, id }) {
  if (kind === 'chat') return { ...draft, chat: null };
  const field = FIELD[kind];
  return { ...draft, [field]: draft[field].filter((item) => item !== id) };
}

// The draft of a new note: the typed text and tags, linked to the chat or the task it was opened from.
export function noteSeed({ text = '', tags = [], chat = null, task = null, facet = null } = {}, context = {}) {
  let draft = { ...draftOf(null), text, tags: [...tags] };
  if (facet && Object.values(FIELD).includes(facet.field)) draft[facet.field] = [facet.id];
  if (chat) draft = withTarget(draft, { kind: 'chat', id: chat }, context);
  if (task) draft = withTarget(draft, { kind: 'task', id: task }, context);
  return draft;
}

const entryOf = (kind, item) => ({ kind, id: kind === 'chat' ? item.key : item.id, title: kind === 'person' ? item.name : item.title });

// The draft's links by name: [{ kind, id, title }].
export function draftLinks(draft, { conversations = [], people = [], counterparties = [], tasks = [] } = {}) {
  const found = (kind, id, list) => { const item = list.find((each) => (kind === 'chat' ? each.key : each.id) === id); return item ? entryOf(kind, item) : null; };
  return [
    draft.chat ? found('chat', draft.chat.key, conversations) : null,
    ...draft.people.map((id) => found('person', id, people)),
    ...draft.counterparties.map((id) => found('counterparty', id, counterparties)),
    ...draft.tasks.map((id) => found('task', id, tasks)),
  ].filter(Boolean);
}

// What the search of «Связи» offers: by a part of the name, at most `each` of a kind, what is linked left out; with no
// words — the latest chats and tasks.
export function noteTargets(query, context, draft, each = 4) {
  const { conversations = [], people = [], counterparties = [], tasks = [] } = context;
  const words = query.trim().toLowerCase();
  const linked = new Set(draftLinks(draft, context).map((item) => `${item.kind} ${item.id}`));
  const pick = (kind, list) => list.map((item) => entryOf(kind, item))
    .filter((item) => !linked.has(`${kind} ${item.id}`) && (!words || String(item.title).toLowerCase().includes(words))).slice(0, each);
  const latest = (list, when) => [...list].sort((a, b) => String(when(b) ?? '').localeCompare(String(when(a) ?? '')));
  const talk = pick('chat', latest(chats(conversations), (item) => item.last));
  const work = pick('task', latest(openTasks(tasks), (item) => item.updatedAt));
  if (!words) return [...talk.slice(0, 3), ...work.slice(0, 3)];
  return [...talk, ...pick('person', livePeople(people)), ...pick('counterparty', liveCounterparties(counterparties)), ...work];
}

// The draft as it is saved: the tags typed into the text count, and a tag still standing in the tag field.
export function finished(draft, text, pending = '') {
  const word = pending.trim();
  const extra = word ? normalizeTag(word.startsWith('#') ? word : `#${word}`) : null;
  return { ...draft, text, tags: [...new Set([...draft.tags, ...typedTags(text), ...(extra && TAG.test(extra) ? [extra] : [])])] };
}

const moment = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(className, text, onClick, label) {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onClick;
  if (label) node.setAttribute('aria-label', label);
  return node;
}
function marked(node, icon) {
  node.prepend(setIcon(element('span', 'note-chip-icon'), icon));
  return node;
}
const field = (className, placeholder, label) => {
  const node = Object.assign(document.createElement('input'), { className: `details-input ${className}`, placeholder });
  node.setAttribute('aria-label', label);
  return node;
};

let current = null; // the open window's close, so a second «Заметка» replaces it

// ctx: { view (null — a new note), seed (noteSeed's), context() → { keys, tasksById, conversations, people,
// counterparties, tasks }, knownTags: [], queueConfig, queue(entry), notify, saved(view | null) }.
// `host` (2026-12-06): the right panel of a wide screen — the form stands in it instead of a window; `onClose()` after
// «Сохранить», «Отмена» or «Удалить» there.
export function openNoteWindow({ view = null, seed = {}, context, knownTags = [], queueConfig, queue, notify, saved = () => {}, host = null, onClose = () => {} }) {
  if (!host) current?.();
  const data = context();
  const before = draftOf(view, data);
  let draft = view ? before : noteSeed(seed, data);
  const start = JSON.stringify(draft);

  const layer = element('div', 'recipient-sheet-layer note-window-layer');
  const sheet = element('div', 'recipient-sheet note-window');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', view ? 'Заметка' : 'Новая заметка');
  const text = Object.assign(document.createElement('textarea'), { className: 'details-input note-text', rows: 4, value: draft.text, placeholder: 'Текст заметки' });
  text.setAttribute('aria-label', 'Текст заметки');

  const tagRow = element('div', 'chips');
  const tagInput = field('note-tag-input', 'Новая метка', 'Новая метка');
  const drawTags = () => {
    const chosen = draft.tags.map((tag) => {
      const chip = button('chip on', `${tag} ×`, () => { draft = { ...draft, tags: draft.tags.filter((item) => item !== tag) }; drawTags(); }, `Убрать метку ${tag}`);
      return chip;
    });
    const offered = knownTags.filter((tag) => !draft.tags.includes(tag)).slice(0, 6)
      .map((tag) => button('chip suggest', tag, () => { draft = { ...draft, tags: [...draft.tags, tag] }; drawTags(); }));
    tagRow.replaceChildren(...chosen, ...offered);
  };
  const addTag = () => {
    if (!tagInput.value.trim()) return;
    const next = finished(draft, '', tagInput.value);
    if (next.tags.length === draft.tags.length) { notify('Метка — одно слово: буквы, цифры, «-» и «_»'); return; }
    draft = { ...draft, tags: next.tags };
    tagInput.value = '';
    drawTags();
  };
  tagInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); addTag(); } });

  const linkRow = element('div', 'chips note-window-links');
  const search = field('note-search', ...(has('chat') ? ['Чат, человек, контрагент или задача', 'Связать с чатом, человеком, контрагентом или задачей'] : ['Задача, человек или контрагент', 'Связать с задачей, человеком или контрагентом']));
  search.type = 'search';
  const found = element('div', 'note-found');
  const drawFound = () => {
    const items = search.dataset.open ? noteTargets(search.value, data, draft) : [];
    found.replaceChildren(...items.map((item) => {
      const row = button('recipient-sheet-row note-found-row', '', () => {
        draft = withTarget(draft, item, data);
        search.value = ''; delete search.dataset.open;
        drawLinks(); drawFound();
      });
      row.append(element('span', 'note-found-title', item.title), element('small', 'note-found-kind', KINDS[item.kind].word));
      return marked(row, KINDS[item.kind].icon);
    }));
    if (search.dataset.open && search.value.trim() && !items.length) found.append(element('p', 'drawer-empty', 'Ничего не нашлось'));
  };
  const drawLinks = () => {
    const links = draftLinks(draft, data);
    linkRow.replaceChildren(...links.map((item) => {
      const chip = button('chip suggest note-link', '', () => { draft = withoutTarget(draft, item); drawLinks(); drawFound(); }, `Убрать связь: ${item.title}`);
      chip.append(element('span', 'note-chip-text', item.title), element('span', 'note-chip-cross', '×'));
      return marked(chip, KINDS[item.kind].icon);
    }));
    linkRow.hidden = !links.length;
  };
  for (const type of ['focus', 'input']) search.addEventListener(type, () => { search.dataset.open = '1'; drawFound(); });

  const remindRow = element('div', 'chips');
  const drawRemind = () => {
    const set = draft.remind;
    const choose = button(`chip ${set ? 'on' : 'suggest'} note-remind-choose`, set ? `Напомнить ${moment.format(new Date(set))}` : 'Напомнить…',
      () => snoozeMenu(choose, { config: queueConfig, onPick: (until) => { draft = { ...draft, remind: until }; drawRemind(); } }));
    marked(choose, 'bell');
    remindRow.replaceChildren(choose, ...(set ? [button('chip suggest', 'Без напоминания', () => { draft = { ...draft, remind: null }; drawRemind(); })] : []));
  };

  const remove = () => { if (host) { sheet.remove(); return; } layer.remove(); document.removeEventListener('keydown', onKey); current = null; };
  const release = host ? null : backStack?.opened(remove); // the system back (Android) closes it
  const close = () => { remove(); release?.(); if (host) onClose(); };
  const onKey = (event) => { if (event.key === 'Escape' && !document.querySelector('.snooze-menu')) close(); };
  const changed = () => tagInput.value.trim() || JSON.stringify({ ...draft, text: text.value }) !== start;
  let busy = false;
  const submit = async () => {
    if (busy) return;
    const next = finished(draft, text.value, tagInput.value);
    if (!next.text.trim() && (!view || view.event.kind === 'text')) { notify('Напишите текст заметки'); text.focus(); return; }
    busy = true;
    try {
      const entries = await noteEntries(next, view, before);
      for (const entry of entries) await queue(entry);
      close();
      saved(view);
    } catch (error) { notify(`Заметка не сохранена. ${error.message}`); busy = false; }
  };
  const erase = async () => {
    try {
      await queue(makeCorrection(view.id, 'delete'));
      close();
      notify('Заметка удалена', { label: 'Отменить', run: () => queue(makeCorrection(view.id, 'restore')) });
    } catch (error) { notify(error.message); }
  };
  text.addEventListener('keydown', (event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); submit(); } });

  const footer = element('div', 'archive-sheet-footer note-window-footer');
  footer.append(...(view ? [button('chip suggest note-erase', 'Удалить', erase)] : []), button('chip suggest muted note-cancel', 'Отмена', close), button('chip on note-save', 'Сохранить', submit));
  if (host) sheet.className = 'note-inline';
  sheet.append(...(host ? [] : [element('p', 'recipient-sheet-title', view ? 'Заметка' : 'Новая заметка')]), text,
    element('h3', 'note-section', 'Метки'), tagRow, tagInput,
    element('h3', 'note-section', 'Связи'), linkRow, search, found,
    element('h3', 'note-section', 'Напоминание'), remindRow, footer);
  // A tap beside the window closes it only while nothing is changed: typed words are not lost to a stray tap.
  layer.onclick = (event) => { if (event.target === layer && !changed()) close(); };
  drawTags(); drawLinks(); drawRemind();
  if (host) { host.replaceChildren(sheet); return close; }
  document.addEventListener('keydown', onKey);
  layer.append(sheet);
  document.body.append(layer);
  current = close;
  if (!view) { text.focus(); text.setSelectionRange(text.value.length, text.value.length); }
  return close;
}
