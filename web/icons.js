// One set of drawn icons for the whole app (review docs/reviews/2026-12-01-mobile-ui-review.md step 3, U-1): 24-px
// grid, one stroke (1.8, round caps and joins — the global `svg` rule in styles.css), no fills but the lit ⚡.
// Emoji stay for what people write; structural marks (boxes, kinds of conversations, snooze, actions) are these.
// `icon(name)` — an <svg> element; `setIcon(node, value)` — a known name draws the icon, anything else is text.

const PATHS = {
  back: '<path d="m14 5-7 7 7 7M7 12h14"/>',
  undo: '<path d="M8 5 3 10l5 5M3 10h10a7 7 0 0 1 7 7"/>',
  redo: '<path d="m16 5 5 5-5 5M21 10H11a7 7 0 0 0-7 7"/>',
  expand: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
  emoji: '<circle cx="12" cy="12" r="9"/><path d="M8 15a5 5 0 0 0 8 0M8 8v2m8-2v2"/>',
  format: '<path d="M4 5h16M12 5v15M8 20h8"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/>',
  inbox: '<path d="M4 13l3-8h10l3 8v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z"/><path d="M4 13h5l1 2h4l1-2h5"/>',
  star: '<path d="m12 3.8 2.5 5.1 5.6.8-4 4 1 5.5-5.1-2.7-5 2.7.9-5.5-4-4 5.6-.8Z"/>',
  next: '<path d="M5 6l7 6-7 6Z"/><path d="M13 6l7 6-7 6"/>',
  sunrise: '<path d="M4 18h16M7 14a5 5 0 0 1 10 0"/><path d="M12 4v4M5.5 8.5 7 10M18.5 8.5 17 10"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>',
  week: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4M7 14.5h10"/>',
  date: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/><rect x="13" y="13" width="4" height="4" rx=".8"/>',
  cloud: '<path d="M7 18a5 5 0 1 1 .9-9.9A6 6 0 0 1 19 10a4 4 0 0 1-1 8Z"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
  hourglass: '<path d="M6.5 3h11M6.5 21h11"/><path d="M8 3v3c0 2.6 3.2 4.4 4 6-.8 1.6-4 3.4-4 6v3M16 3v3c0 2.6-3.2 4.4-4 6 .8 1.6 4 3.4 4 6v3"/>',
  chat: '<path d="M20 14a3 3 0 0 1-3 3h-6l-5 3v-3a3 3 0 0 1-2-3V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3z"/>',
  group: '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M15.5 5.8a3 3 0 0 1 0 5.4M17.5 14.2A5.5 5.5 0 0 1 20.5 19"/>',
  phone: '<path d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2 2A16 16 0 0 1 4.5 5.5a2 2 0 0 1 2-2Z"/>',
  clip: '<path d="m8 13 7-7a3 3 0 0 1 4 4L9 20a5 5 0 0 1-7-7L13 2"/>',
  note: '<path d="M5 4h10l4 4v12H5Z"/><path d="M15 4v4h4M8.5 12h7M8.5 15.5h5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  archive: '<rect x="3.5" y="4.5" width="17" height="4.5" rx="1"/><path d="M5 9v9.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V9M10 13h4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z"/>',
  sunset: '<path d="M4 18h16M7 14a5 5 0 0 1 10 0"/><path d="M12 9V4M9.5 6.5 12 9l2.5-2.5"/>',
  coffee: '<path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5Z"/><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16M9 3.5v2M12 3.5v2"/>',
  halfday: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17" fill="currentColor" stroke="none"/>',
  tag: '<path d="M3.5 4.5h8l9 9-7 7-9-9Z"/><circle cx="8" cy="9" r="1.3"/>',
  flag: '<path d="M6 21V4"/><path d="M6 4h11l-2 4 2 4H6"/>',
  repeat: '<path d="M17 3l3 3-3 3"/><path d="M4 11V9a3 3 0 0 1 3-3h13"/><path d="M7 21l-3-3 3-3"/><path d="M20 13v2a3 3 0 0 1-3 3H4"/>',
  person: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
  'person-add': '<circle cx="10" cy="8.5" r="3.5"/><path d="M3 19.5c.8-3.6 3.6-5.5 7-5.5 1.5 0 2.9.4 4 1.1M18 13v6M15 16h6"/>',
  sparkle: '<path d="M12 3.5 13.6 8a2 2 0 0 0 1.3 1.3l4.6 1.6-4.6 1.6a2 2 0 0 0-1.3 1.3L12 18.5l-1.6-4.7a2 2 0 0 0-1.3-1.3l-4.6-1.6 4.6-1.6A2 2 0 0 0 10.4 8Z"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.5 3.5 5.5 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.5-3.5-8.5s1-6 3.5-8.5Z"/>',
  speaker: '<path d="M4 10v4h3l6 4V6L7 10Z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.3"/>',
  task: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12.5 2.8 2.8L16.5 9"/>',
  play: '<path d="M7 5l12 7-12 7Z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  home: '<path d="M4 20.5V10l8-6 8 6v10.5ZM10 20.5v-6h4v6"/>',
  into: '<path d="M5 4v8a3 3 0 0 0 3 3h11M15 11l4 4-4 4"/>',
  chart: '<path d="M4 20.5h16M7 17v-6M12 17V5M17 17V9"/>',
  alert: '<path d="M12 4 2.8 19.5h18.4Z"/><path d="M12 10v4.5M12 17.2v.1"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7Z"/>',
  folder: '<path d="M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"/>',
  goal: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
  sort: '<path d="M7 5v14M4 16l3 3 3-3M17 19V5M14 8l3-3 3 3"/>',
  filter: '<path d="M4 5h16l-6 8v5l-4 2v-7Z"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16Z"/><path d="M13.5 6.5l4 4"/>',
  trash: '<path d="M5 7h14M10 7V4.5h4V7"/><path d="M6.5 7l1 13h9l1-13M10 11v6M14 11v6"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  cross: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8"/><circle cx="12" cy="12" r="6.5"/>',
  pulse: '<path d="M3 12h4l2.5-6 5 12 2.5-6h4"/>',
  bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15Z"/><path d="M10 21h4"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  tack: '<path d="M8 3h8l-1 7 3.5 3.5V15h-13v-1.5L9 10 8 3ZM12 15v6M7 3h10"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c2 0 2.5-1.5 1.5-3s0-3 2-3H17c6 0 5-12-5-12Z"/><circle cx="7.5" cy="12" r="0.8"/><circle cx="10" cy="8" r="0.8"/><circle cx="15" cy="8" r="0.8"/><circle cx="17.5" cy="11.5" r="0.8"/>',
  board: '<rect x="3" y="3" width="7" height="10" rx="1.5"/><rect x="14" y="3" width="7" height="6" rx="1.5"/><rect x="3" y="17" width="7" height="4" rx="1.5"/><rect x="14" y="13" width="7" height="8" rx="1.5"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  forward: '<path d="m9 6 6 6-6 6"/>',
  unlink: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/><path d="M4.5 19.5 19.5 4.5"/>',
  history: '<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5M12 8v4.2l2.8 1.8"/>',
  list:'<path d="M9 6.5h11M9 12h11M9 17.5h11"/><circle cx="4.8" cy="6.5" r=".9"/><circle cx="4.8" cy="12" r=".9"/><circle cx="4.8" cy="17.5" r=".9"/>',
};

export const isIcon = (value) => Object.hasOwn(PATHS, value);

export function iconMarkup(name) {
  return `<svg class="ui-icon icon-${name}" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name] ?? ''}</svg>`;
}

export function icon(name, className = '') {
  const holder = document.createElement('span');
  holder.innerHTML = iconMarkup(name);
  const node = holder.firstChild;
  if (className) node.classList.add(...className.split(' ').filter(Boolean));
  return node;
}

// A known name draws the icon, anything else stays text (a glyph like ↧ or ✕).
export function setIcon(node, value) {
  if (isIcon(value)) node.innerHTML = iconMarkup(value);
  else node.textContent = value ?? '';
  return node;
}
