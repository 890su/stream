import { suggestTags, tagStats, typedTags, normalizeTag } from './suggest.js';

const SPARK = '<svg class="spark" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 13.8 10.2 20.5 12 13.8 13.8 12 20.5 10.2 13.8 3.5 12 10.2 10.2Z"/></svg>';
const TAG = /^#[\p{L}0-9_-]+$/u;

// Tags in the row above the composer (CONCEPT.md §2.2, §2.9): suggested (off), switched on by the owner, switched on
// automatically; `lead()` puts the chosen conversation or task and the recipient before them. With
// `dictionary.input_suggestions` off (owner, 2026-12-03: the panel is put away for now) nothing is offered or switched on
// by itself: the row holds only what the owner chose. The link window (linkwindow.js) shows every tag through
// `ordered()`. Remembers what the owner did with suggestions, which is saved with the message as payload.data.tagging.
export function createTagRow({ dictionary, getViews, onChange, lead = () => [], override = () => null }) {
  const row = document.querySelector('#tag-chips');
  const offers = dictionary.input_suggestions !== false;
  const owner = new Set(); // switched on by the owner (row, full list or new tag)
  const auto = new Set(); // switched on by the suggester and still on
  const off = new Set(); // switched on by the suggester, then switched off by the owner
  let typed = []; // hashtags written in the text: on while they are in the text
  const mutedTyped = new Set(); // typed hashtags the owner switched off in the row
  let suggestions = [];
  let shown = []; // inactive suggestions visible in the row at send time
  let statsSource;
  let stats = new Map();

  const currentStats = () => {
    const views = getViews();
    if (views !== statsSource) { statsSource = views; stats = tagStats(views); } // recomputed once per feed render
    return stats;
  };
  const typedOn = () => typed.filter((tag) => !mutedTyped.has(tag));
  const active = () => [...new Set([...owner, ...typedOn(), ...auto])];

  function update(text = '') {
    typed = typedTags(text);
    suggestions = suggestTags({ text, stats: currentStats(), dictionary });
    // An automatic tag follows the text: it goes away when the text no longer supports it.
    const confident = new Set(offers ? suggestions.filter((item) => item.auto).map((item) => item.tag) : []);
    for (const tag of [...auto]) if (!confident.has(tag)) auto.delete(tag);
    for (const tag of confident) if (!off.has(tag) && !owner.has(tag) && !typed.includes(tag)) auto.add(tag);
    render();
  }

  function toggle(tag) {
    if (auto.has(tag)) { auto.delete(tag); off.add(tag); }
    else if (owner.has(tag)) owner.delete(tag);
    else if (typed.includes(tag) && !mutedTyped.has(tag)) mutedTyped.add(tag);
    else { owner.add(tag); off.delete(tag); mutedTyped.delete(tag); }
    render();
  }

  function chip(tag, state) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `chip ${state}`;
    button.dataset.tag = tag;
    button.setAttribute('aria-pressed', String(state !== 'suggest'));
    button.setAttribute('aria-label', state === 'auto' ? `${tag}, включена автоматически` : tag);
    if (state === 'auto') button.innerHTML = SPARK;
    button.append(tag);
    button.onclick = () => { const other = override(); if (other) { other.click(tag); render(); } else toggle(tag); };
    return button;
  }

  function render() {
    const on = active();
    const autoOn = new Set(auto);
    // Switched-off automatic tags stay in the row, inactive, so one tap brings them back.
    shown = [...new Set([...off, ...suggestions.map((item) => item.tag)])].filter((tag) => !on.includes(tag));
    const other = override();
    if (other) { // a selection: every frequent tag, lit when all selected messages carry it
      const all = offers ? suggestions.map((item) => item.tag) : [];
      row.replaceChildren(...lead(), ...all.map((tag) => chip(tag, other.stateOf(tag) ? 'on' : 'suggest')));
      return;
    }
    // Panel put away: a typed hashtag is seen in the text itself, so only the tags picked by hand are shown.
    const inRow = offers ? on : [...owner];
    row.replaceChildren(...lead(), ...inRow.map((tag) => chip(tag, autoOn.has(tag) ? 'auto' : 'on')), ...(offers ? shown : []).map((tag) => chip(tag, 'suggest')));
    onChange(on);
  }

  // Every tag, most likely first: switched on, suggested, then the dictionary and used tags by frequency.
  function ordered() {
    const on = active();
    const stats = currentStats();
    const count = (tag) => stats.get(tag)?.uses ?? 0;
    const rest = [...new Set([...dictionary.tags.map((entry) => normalizeTag(entry.tag)), ...stats.keys()])]
      .filter((tag) => !on.includes(tag) && !shown.includes(tag))
      .sort((a, b) => count(b) - count(a) || a.localeCompare(b, 'ru'));
    return [...on.map((tag) => ({ tag, state: auto.has(tag) ? 'auto' : 'on' })), ...shown.map((tag) => ({ tag, state: 'suggest' })), ...rest.map((tag) => ({ tag, state: 'suggest' }))];
  }

  function addNew(raw) {
    const tag = normalizeTag(raw.trim().startsWith('#') ? raw.trim() : `#${raw.trim()}`);
    if (!TAG.test(tag)) return false;
    owner.add(tag); off.delete(tag); render();
    return true;
  }

  function reset(initial = []) {
    owner.clear(); auto.clear(); off.clear(); mutedTyped.clear(); typed = [];
    for (const tag of initial) owner.add(normalizeTag(tag));
  }

  // Feedback for this message; omitted when the suggester showed nothing and no tag was set.
  function tagging() {
    const on = active();
    const autoList = on.filter((tag) => auto.has(tag));
    const result = {
      engine: dictionary.engine, suggested: offers ? shown.filter((tag) => !on.includes(tag) && !off.has(tag)) : [], auto: autoList,
      owner_on: on.filter((tag) => !auto.has(tag)), owner_off: [...off].filter((tag) => !on.includes(tag)),
    };
    return Object.values(result).some((value) => Array.isArray(value) && value.length) ? result : undefined;
  }

  return { update, reset, active, tagging, addNew, render, ordered, chip };
}

const LINK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>';
const UNLINK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-.5.5"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l.5-.5"/><path d="M4 4l16 16"/></svg>';

function roundIcon(svg, label, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chip round-chip';
  button.innerHTML = svg;
  button.setAttribute('aria-label', label);
  button.onclick = onClick;
  return button;
}

// Chips of a selection (select.js) at the start of the tag row: link / unlink the selected messages.
export function leadButtons({ selection }) {
  if (!selection) return [];
  return [roundIcon(LINK, 'Привязать выбранные', () => selection.link()), roundIcon(UNLINK, 'Отвязать выбранные', () => selection.unlink())];
}
