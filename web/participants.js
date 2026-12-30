// «Участники» of the task card (owner's design, 2026-11-19): a cloud of tiles — role icons · name. The icons say the
// roles without words (owner, 2026-12-19; the words — a tooltip and the menu): 👤 Участник, ✎ Постановщик, 💼 Контрагент,
// 🔧 Исполнитель, 🛡 Ответственный, 🔍 Контролёр, 👁 Наблюдатель. They open the menu: the roles switched on and off
// with the menu staying open, «Не отвечать», «Убрать из задачи». A tap on the name switches the participant off and on
// outside the card (an answer from the task does not go to a switched-off one). The directory's counterparty of the task is a tile too (◆ / ⌂). Up to four rows of tiles;
// more — the cloud widens and scrolls sideways. «+» without a label adds a participant (as Участник). The same tiles
// in one sideways line over the tags of an open conversation (`strip`, peoplerow.js): the conversation's task is
// edited, so a conversation and its task have one set of participants. Pure helpers are tested in node.
import { partyName, partyOfEvent, LIST_ROLES, PARTY_LABELS } from './parties.js';
import { delegateOptions } from './taskactions.js';
import { personForm } from './taskbar.js';
import { holding } from './holdrender.js';
import { counterpartyLine } from './counterpartyline.js';
import { element, button } from './dom.js';

// The roles' drawings (24-px grid, the app's stroke): a person, a pen, a briefcase, a wrench, a shield, a magnifier, an eye.
export const ROLE_ICONS = {
  members: '<circle cx="12" cy="8.5" r="3.6"/><path d="M4.8 20a7.2 7.2 0 0 1 14.4 0"/>',
  author: '<path d="M4 20h4L19 9l-4-4L4 16Z"/><path d="m13.5 6.5 4 4"/>',
  counterparty: '<rect x="3.5" y="7.5" width="17" height="12" rx="2"/><path d="M9 7.5v-2A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5v2M3.5 12.5h17"/>',
  executors: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.4-3.4a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9Z"/>',
  responsible: '<path d="M12 21s7.5-3.5 7.5-9.5V5.5L12 3 4.5 5.5v6C4.5 17.5 12 21 12 21Z"/><path d="m9 12 2 2 4-4"/>',
  controller: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
  watchers: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',
};
const svg = (paths) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
// The tile's icons: one per role (at most three), a plain participant — the person.
export const roleIcons = (roles) => (roles.length ? roles.slice(0, 3) : ['members']);

export const ROLE_TITLES = { members: 'Участник', author: 'Постановщик', counterparty: 'Контрагент', executors: 'Исполнитель', responsible: 'Ответственный', controller: 'Контролёр', watchers: 'Наблюдатель' };
export const ROLES = ['author', 'counterparty', 'executors', 'responsible', 'controller', 'watchers']; // the menu after «Участник»
const ALL = [...ROLES, 'members'];
const has = (roles, role, party) => (LIST_ROLES.has(role) ? (roles?.[role] ?? []).includes(party) : roles?.[role] === party);

// [{ party, roles, muted }]: every party with a role or plain (members), me first, then in the order roles name them.
export function participants(task) {
  const byParty = new Map();
  for (const role of ALL) {
    for (const party of [task.roles?.[role]].flat().filter(Boolean)) {
      if (!byParty.has(party)) byParty.set(party, []);
      if (role !== 'members') byParty.get(party).push(role);
    }
  }
  const muted = new Set(task.muted ?? []);
  return [...byParty.entries()].map(([party, roles]) => ({ party, roles, muted: muted.has(party) }))
    .sort((a, b) => Number(b.party === 'me') - Number(a.party === 'me'));
}

export function taskParties(task, views) {
  const parties = participants(task).map((item) => item.party);
  const internal = new Set(['me', ...parties.filter((party) => Object.hasOwn(PARTY_LABELS, party))]);
  for (const view of views) {
    const party = partyOfEvent(view.event);
    if (Object.hasOwn(PARTY_LABELS, party)) internal.add(party);
  }
  for (const entry of task.history ?? []) {
    if (entry.change?.processor) internal.add('ai');
    else if (Object.hasOwn(PARTY_LABELS, entry.author)) internal.add(entry.author);
  }
  return { internal: Object.keys(PARTY_LABELS).filter((party) => internal.has(party)),
    // A person of the tasks app has no chat here: the shared block names them (sharedblock.js), the comments are the talk.
    external: parties.filter((party) => !Object.hasOwn(PARTY_LABELS, party) && !party.startsWith('user:')) };
}

// The roles change that switches `role` for `party`. Nobody drops out with it: the party, and the former holder of a
// single role, stay as plain participants. `members` — «Участник»: every role of the party off.
export function toggleRole(roles, party, role) {
  const members = roles?.members ?? [];
  const keep = (list, ...parties) => [...new Set([...list, ...parties.filter(Boolean)])];
  if (role === 'members') return { ...withoutRoles(roles, party), members: keep(members, party) };
  if (role === 'executors') return { ...doerChange(roles, party), members: keep(members, party) };
  if (LIST_ROLES.has(role)) {
    const list = roles?.[role] ?? [];
    return { [role]: list.includes(party) ? list.filter((item) => item !== party) : [...list, party], members: keep(members, party) };
  }
  const before = roles?.[role] ?? null;
  return { [role]: before === party ? null : party, members: keep(members, party, before !== party ? before : null) };
}

// «Исполнитель» switched for `party` (owner, 2026-12-24: the same as giving the task to them): with nobody but me doing it they do it
// instead of me and I check; others are joined. The last of them taken off — the task is mine to do again.
function doerChange(roles, party) {
  const list = roles?.executors ?? [];
  if (list.includes(party)) return lastDoer(roles, list.filter((item) => item !== party));
  if (party !== 'me' && list.every((item) => item === 'me')) return { executors: [party], ...(roles?.controller ? {} : { controller: 'me' }) };
  return { executors: [...list, party] };
}
const lastDoer = (roles, left) => (left.length ? { executors: left } : { executors: ['me'], ...(roles?.controller === 'me' ? { controller: null } : {}) });

// Every role of `party` off (members kept as they are).
function withoutRoles(roles, party) {
  const change = {};
  for (const role of ROLES) {
    if (!has(roles, role, party)) continue;
    if (role === 'executors') { Object.assign(change, lastDoer(roles, roles.executors.filter((item) => item !== party))); continue; }
    change[role] = LIST_ROLES.has(role) ? roles[role].filter((item) => item !== party) : null;
  }
  return change;
}

// The roles change that takes `party` out of the task.
export function removeParticipant(roles, party) {
  const change = withoutRoles(roles, party);
  if ((roles?.members ?? []).includes(party)) change.members = roles.members.filter((item) => item !== party);
  return change;
}

// The muted list after a tap on the name.
export const toggleMuted = (task, party) => ((task.muted ?? []).includes(party) ? task.muted.filter((item) => item !== party) : [...(task.muted ?? []), party]);

// A personal chat of a switched-off participant gets no answer from the task or the conversation by default.
export const answerable = (conversation, muted = []) => Boolean(conversation.reply) && (conversation.reply.group || !muted.includes(`tg:${conversation.reply.chat_id}`));

// The tile's label: «Участник» is not shown; several roles are joined.
export const roleLabel = (roles) => roles.map((role) => ROLE_TITLES[role]).join(', ');

// A tile: the role icons (a button, the roles' names its tooltip) or a glyph, the name (a button), the channel a message
// goes through (the card, 2026-11-25: in place of 📣). Taking out is in the roles' menu (owner, 2026-12-19: × beside a
// name was hit by chance and had no «Вернуть»); the task's line of interlocutors has × again on a tile not chosen, with «Вернуть».
// One look for every tile (owner, 2026-12-30): the channel first, then the name, then the role icons, × at the right; a glyph
// in place of the roles (✎ the notes, ◆ ⌂ the counterparty) stays before the name.
function tile({ icon, roles = [], iconLabel, onIcon, name, nameLabel, onName, off = false, selected = false, selectable = false, channel = null, onRemove = null }) {
  const node = element('span', `person-tile${off ? ' off' : ''}${selected ? ' selected' : ''}${channel ? ' with-channel' : ''}`);
  const glyph = button(`person-tile-icon${roles.length > 1 ? ' several' : ''}`, '', onIcon, iconLabel);
  if (icon) glyph.textContent = icon; else glyph.innerHTML = roleIcons(roles).map((role) => svg(ROLE_ICONS[role])).join('');
  if (iconLabel) glyph.title = iconLabel;
  if (channel) {
    if (typeof channel === 'string') node.append(element('span', 'person-tile-channel', channel));
    else { const mark = element('span', 'person-tile-channel'); mark.append(channel); node.append(mark); }
  }
  const label = button(selectable ? 'person-tile-body' : 'person-tile-name', selectable ? '' : name, onName, nameLabel);
  if (selectable) {
    label.append(element('span', 'person-tile-caption', name));
    label.setAttribute('aria-pressed', String(selected));
  } else if (off !== null) label.setAttribute('aria-pressed', String(!off));
  if (icon) node.append(glyph, label); else node.append(label, glyph);
  // × at the right of a tile not chosen (the task's line of interlocutors, owner 2026-12-24 — now with «Вернуть»).
  if (onRemove && !selected) node.append(button('person-tile-remove', '×', onRemove, `Убрать из задачи: ${name}`));
  return node;
}

// A chip of the roles' menu: the role's icon and its name — the menu is where the icons are learnt.
function roleChip(className, role, onClick) {
  const chip = button(`${className} role-chip`, '', onClick);
  chip.innerHTML = svg(ROLE_ICONS[role]);
  chip.append(element('span', '', ROLE_TITLES[role]));
  return chip;
}

// A long press on a tile of the card (its channel, cardpick.js): `onHold()` true — it acted, the tap that ends the press
// does nothing; a move (the strip scrolls) cancels it.
const HOLD_MS = 500;
function holdable(node, onHold) {
  let timer = 0;
  let start = null;
  let held = false;
  const cancel = () => { clearTimeout(timer); timer = 0; };
  node.addEventListener('pointerdown', (event) => {
    if (event.button > 0) return;
    held = false;
    start = { x: event.clientX, y: event.clientY };
    cancel();
    timer = setTimeout(() => { timer = 0; held = Boolean(onHold()); if (held) navigator.vibrate?.(10); }, HOLD_MS);
  });
  node.addEventListener('pointermove', (event) => { if (timer && start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) cancel(); });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel']) node.addEventListener(type, cancel);
  node.addEventListener('contextmenu', (event) => { if (held || timer) event.preventDefault(); });
  node.addEventListener('click', (event) => { if (!held) return; held = false; event.preventDefault(); event.stopImmediatePropagation(); }, true);
}

// Up to four rows of tiles; more — the inner box widens until they fit in four rows, and the cloud scrolls sideways.
const ROWS = 4;
function fitRows(cloud, inner) {
  requestAnimationFrame(() => {
    if (!cloud.isConnected) return;
    inner.style.width = '';
    const first = inner.firstElementChild;
    if (!first) return;
    const gap = parseFloat(getComputedStyle(inner).rowGap) || 0;
    const max = ROWS * first.offsetHeight + (ROWS - 1) * gap + 1;
    let width = cloud.clientWidth;
    while (inner.scrollHeight > max && width < 6000) { width += 80; inner.style.width = `${width}px`; }
    cloud.classList.toggle('wide', width > cloud.clientWidth);
  });
}

// Open menus survive redraws (each change redraws the card): `<task id>|<group>|<party>` or `…|+`.
let openMenu = null;
// The roles' menu of a participant just added through the card's picker (details.js) opens with the redraw.
// A redraw may come before the added one does (the change is on its way): the menu waits for them a few seconds.
let awaitedUntil = 0;
export const openRolesOf = (taskId, group, party) => { openMenu = `${taskId}|${group}|${party}`; awaitedUntil = Date.now() + 3000; };

// ctx: { views (the task's messages), people, counterparties (the directory), save(change), savePerson, saveCounterparty,
//   onOpenCounterparty(id), strip (one sideways line, no counterparty question), readOnly(text) — no task: the tiles
//   only show who is there, a tap says `text`; select — the task card's line: { order (parties, the chosen first),
//   selected (a party or a list of them), onSelect(party), channelOf(party) — the tile's channel mark or null,
//   onHold(party) — a long press } — a tap on the name chooses whose conversation shows; «Не отвечать» moves to the roles;
//   wrap — the tiles go row after row, the cloud never widens sideways; hideAdd — no «+» (the caller has its own) }
export function participantsBlock(task, ctx) {
  const { views = [], people = [], save } = ctx;
  const box = element('div', `card-people${ctx.strip ? ' strip' : ''}`);
  const menu = element('div', 'chips card-people-menu');
  const prefix = `${task.id}|${ctx.menuGroup ?? 'default'}|`;
  const nameOf = ctx.nameOf ?? ((party) => people.find((person) => person.status !== 'deleted' && person.points.includes(party))?.name ?? partyName(party, views));
  const setRoles = (change) => { openMenu = null; holding(menu, false); save({ op: 'update', roles: change }); };
  // A role switched in the open menu: the menu stays (the redraw brings it back) — several roles in one go.
  // The held redraw is let through (holdrender.js), `openMenu` brings the menu back with the new roles.
  const switchRole = (change) => { holding(menu, false); save({ op: 'update', roles: change }); };
  const show = (key, nodes) => {
    openMenu = nodes ? key : null;
    holding(menu, Boolean(nodes));
    menu.replaceChildren(...(nodes ?? []));
  };

  // The roles of one participant: «Участник» first, then the roles; the ones held are on.
  const muteChip = (party) => {
    const off = (task.muted ?? []).includes(party);
    return button('chip suggest', off ? 'Отвечать ему' : 'Не отвечать ему', () => { show(null); save({ op: 'update', muted: toggleMuted(task, party) }); });
  };
  const removeChip = (party) => button('chip suggest danger', 'Убрать из задачи', () => {
    show(null);
    const muted = (task.muted ?? []).includes(party);
    save({ op: 'update', roles: removeParticipant(task.roles, party), ...(muted ? { muted: toggleMuted(task, party) } : {}) });
  });
  const rolesMenu = (party, held) => [element('span', 'picker-section', nameOf(party)),
    roleChip(`chip ${held.length ? 'suggest' : 'on'}`, 'members', () => switchRole(toggleRole(task.roles, party, 'members'))),
    ...ROLES.map((role) => {
      const chip = roleChip(`chip ${held.includes(role) ? 'on' : 'suggest'}`, role, () => switchRole(toggleRole(task.roles, party, role)));
      chip.setAttribute('aria-pressed', String(held.includes(role)));
      return chip;
    }),
    ...(ctx.select && !Object.hasOwn(PARTY_LABELS, party) ? [muteChip(party)] : []),
    ...(ctx.readOnly ? [] : [removeChip(party)]),
    button('chip suggest muted', 'Готово', () => show(null))];

  const cloud = element('div', 'people-cloud');
  const inner = element('div', 'people-cloud-inner');
  cloud.append(inner);
  const listed = participants(task);
  const isSelected = (party) => [ctx.select?.selected].flat().includes(party);
  const ordered = ctx.select ? ctx.select.order.map((party) => listed.find((item) => item.party === party) ?? (Object.hasOwn(PARTY_LABELS, party) ? { party, notes: true } : null)).filter(Boolean) : listed;
  for (const { party, roles, muted, notes } of ordered) {
    const key = prefix + party;
    const name = nameOf(party);
    if (notes) {
      const open = () => ctx.select.onSelect(party);
      inner.append(tile({ icon: '✎', iconLabel: name, name, nameLabel: `Лента: ${name}`, off: null, selected: isSelected(party), selectable: true, onIcon: open, onName: open }));
      continue;
    }
    if (ctx.readOnly) { inner.append(tile({ roles, name, off: null, iconLabel: roleLabel(roles) || ROLE_TITLES.members, nameLabel: name, onIcon: () => ctx.readOnly(), onName: () => ctx.readOnly() })); continue; }
    const selected = isSelected(party);
    const label = roleLabel(roles) || ROLE_TITLES.members;
    const node = tile({ roles, name, off: muted, selected, selectable: Boolean(ctx.select), channel: ctx.select?.channelOf?.(party) ?? null,
      // A task beside the list (owner, 2026-12-24): the icon opens the person's card deeper in the panel; else — the roles.
      iconLabel: ctx.select?.onPerson ? `Карточка: ${name}` : `${label} — изменить`, onIcon: ctx.select?.onPerson ? () => ctx.select.onPerson(party) : () => (openMenu === key ? show(null) : show(key, rolesMenu(party, roles))),
      nameLabel: ctx.select ? `${Object.hasOwn(PARTY_LABELS, party) ? 'Лента' : 'Чат'}: ${name}` : muted ? `${name}: отключён, включить` : `${name}: включён, отключить`,
      // `onSelect` false — nothing to open for this one (me): the roles instead.
      onName: ctx.select ? () => { show(null); if (ctx.select.onSelect(party) === false) show(key, rolesMenu(party, roles)); } : () => save({ op: 'update', muted: toggleMuted(task, party) }),
      onRemove: ctx.select?.onRemove && party !== 'me' && !Object.hasOwn(PARTY_LABELS, party) ? () => { show(null); ctx.select.onRemove(party); } : null });
    if (ctx.select) node.dataset.party = party;
    if (ctx.select?.onHold) holdable(node.querySelector('.person-tile-body'), () => ctx.select.onHold(party));
    inner.append(node);
  }

  // The counterparty of the directory: ◆ an organization, ⌂ an address; the icon changes it, the name opens its card.
  const counterparty = task.counterparty ? (ctx.counterparties ?? []).find((item) => item.id === task.counterparty) : null;
  const directory = { people, counterparties: ctx.counterparties ?? [], save, savePerson: ctx.savePerson, saveCounterparty: ctx.saveCounterparty, onOpen: ctx.onOpenCounterparty };
  if (counterparty) {
    const key = prefix + 'counterparty';
    const change = () => [counterpartyLine(task, { ...directory, picking: true }),
      button('chip suggest danger', 'Убрать контрагента', () => { show(null); save({ op: 'update', counterparty: null }); }), button('chip suggest muted', 'Закрыть', () => show(null))];
    inner.append(tile({ icon: counterparty.kind === 'address' ? '⌂' : '◆', iconLabel: 'Контрагент — сменить',
      onIcon: () => (openMenu === key ? show(null) : show(key, change())), off: null,
      name: `${counterparty.title}${counterparty.status === 'archived' ? ' (в архиве)' : ''}`, nameLabel: 'Карточка контрагента', onName: () => ctx.onOpenCounterparty?.(counterparty.id) }));
  }

  // «+»: me, the people of the task's conversations, the directory, «Другой…» — added as Участник.
  const addKey = prefix + '+';
  const addMenu = () => {
    const known = new Set(participants(task).map((item) => item.party));
    const candidates = [{ party: 'me', name: 'Я' }, ...delegateOptions(views),
      ...people.filter((person) => person.status !== 'deleted' && person.points.length).map((person) => ({ party: person.points[0], name: person.name }))]
      .filter((item, index, list) => !known.has(item.party) && list.findIndex((other) => other.party === item.party) === index).slice(0, 12);
    // The one added gets their roles' menu at once: a role is the next thing to say (owner, 2026-12-19).
    const add = (party) => { setRoles({ members: [...new Set([...(task.roles?.members ?? []), party])] }); openMenu = prefix + party; awaitedUntil = Date.now() + 3000; };
    return [element('span', 'picker-section', 'Добавить'), ...candidates.map(({ party, name }) => button('chip suggest', name, () => add(party))),
      button('chip suggest', 'Другой…', () => show(addKey, [personForm(add)])),
      button('chip suggest muted', 'Закрыть', () => show(null))];
  };
  const plus = button('people-add', '+', (event) => {
    if (ctx.onAdd) { show(null); ctx.onAdd(event.currentTarget); }
    else if (openMenu === addKey) show(null);
    else show(addKey, addMenu());
  }, 'Добавить участника');
  if (ctx.onAdd) { plus.setAttribute('aria-haspopup', 'dialog'); plus.setAttribute('aria-expanded', 'false'); }
  const row = element('div', 'people-row');
  row.append(cloud);
  if (!ctx.readOnly && !ctx.hideAdd) row.append(plus);
  box.append(row, menu);
  if (!inner.childElementCount) cloud.append(element('p', 'drawer-empty', ctx.emptyLabel ?? 'Участников нет'));

  // No counterparty yet: the triage's question or a choice, under the cloud.
  if (!counterparty && !task.filed && ctx.counterparties && !ctx.strip) box.append(counterpartyLine(task, directory));

  // A menu open before the redraw comes back.
  if (!ctx.onAdd && openMenu === addKey) show(addKey, addMenu());
  else if (openMenu?.startsWith(prefix)) {
    const party = openMenu.slice(prefix.length);
    const found = ordered.find((item) => item.party === party && !item.notes);
    if (party === 'counterparty' && counterparty) show(openMenu, [counterpartyLine(task, { ...directory, picking: true }),
      button('chip suggest danger', 'Убрать контрагента', () => { show(null); save({ op: 'update', counterparty: null }); }), button('chip suggest muted', 'Закрыть', () => show(null))]);
    else if (found) show(openMenu, rolesMenu(party, found.roles));
    else if (Date.now() > awaitedUntil) openMenu = null;
  }
  if (!ctx.strip && !ctx.wrap) fitRows(cloud, inner); // `wrap` (the chat's task card): row after row, as many as there are
  return box;
}
