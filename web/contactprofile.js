// Edit a single source contact without rewriting unchanged imported fields.
import { popup } from './plusmenu.js';
import { nameParts, jobsOf } from './contactlinks.js';
import { emailChange, emailEntries, ADDRESS } from './emaillist.js';

export function node(tag, cls, text) {
  const item = document.createElement(tag);
  item.className = cls;
  if (text) item.textContent = text;
  if (tag === 'button') item.type = 'button';
  return item;
}

export function contactSheet(title) {
  const dialog = node('dialog', 'sheet profile-sheet');
  dialog.setAttribute('aria-label', title);
  const win = popup(dialog);
  const body = node('div', 'sheet-body profile-body');
  const head = node('header', 'profile-line');
  const close = node('button', 'link-button', 'Закрыть');
  close.onclick = () => win.close();
  head.append(node('h2', '', title), close);
  body.append(head);
  dialog.append(body);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  return { ...win, body, dialog };
}

export function profileChange(person, draft) {
  const change = {};
  const old = nameParts(person);
  const profile = {};
  if (old.given !== draft.given || old.family !== draft.family) {
    const name = [draft.given, draft.family].filter(Boolean).join(' ');
    if (!name || name.length > 120) throw new Error('Укажите имя или фамилию. Вместе до 120 символов.');
    change.name = name;
    Object.assign(profile, { given: draft.given, family: draft.family });
  }
  const different = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
  const jobs = (items) => items.map(({ name, title }) => ({ name: name ?? '', title: title ?? '' })).filter((j) => j.name || j.title);
  if (different(jobs(jobsOf(person)), jobs(draft.organizations))) profile.organizations = jobs(draft.organizations);
  if (Object.keys(profile).length) change.profile = profile;
  for (const key of ['phones', 'telegram', 'addresses', 'note']) if (different(person[key], draft[key])) change[key] = draft[key];
  const entries = emailEntries(draft.emails.map((e) => e.address), Object.fromEntries(draft.emails.map((e) => [e.address.toLowerCase(), e.label])));
  if (different(entries, emailEntries(person.emails, person.emailLabels))) {
    if (entries.some((e) => !ADDRESS.test(e.address))) throw new Error('Проверьте адрес электронной почты');
    Object.assign(change, emailChange(entries));
  }
  return change;
}

export function editProfile(person, ctx) {
  const sheet = contactSheet('Изменить контакт');
  profileForm(person, ctx, { body: sheet.body, done: () => sheet.close() });
  sheet.show();
}

// The fields into `body`; `done` — after a save or «Отмена» (an inline form has one; a sheet has «Закрыть»).
export function profileForm(person, ctx, { body, done, inline = !body.closest?.('dialog') }) {
  const input = (label, value, limit = 200, multiline = false) => {
    const wrap = node('label', 'profile-input', label);
    const field = node(multiline ? 'textarea' : 'input', 'details-input');
    field.value = value ?? '';
    field.maxLength = limit;
    wrap.append(field);
    return { wrap, value: () => field.value.trim() };
  };
  const groupTitle = (label) => body.append(node('h3', 'person-label', label));
  const names = nameParts(person);
  const given = input(ctx.profileLabels?.given ?? 'Имя', names.given, 120);
  const family = input(ctx.profileLabels?.family ?? 'Фамилия', names.family, 120);
  const line = node('div', 'profile-line');
  line.append(given.wrap, family.wrap);
  body.append(line);
  const copies = (person.google ?? []).filter((c) => !c.deleted).map((c) => c.account);
  if (copies.length) body.append(node('p', 'person-caption', 'Связанные аккаунты · ' + copies.join(', ')));
  function rows(label, values, fields) {
    const group = node('div', 'profile-group');
    const entries = new Map();
    function add(value = {}) {
      const row = node('div', 'profile-line');
      const items = Object.entries(fields).map(([key, title]) => [key, input(title, value[key], key === 'label' ? 40 : 200)]);
      const remove = node('button', 'link-button', '×');
      remove.setAttribute('aria-label', 'Убрать строку · ' + label);
      remove.onclick = () => { row.remove(); entries.delete(row); };
      row.append(...items.map(([, field]) => field.wrap), remove);
      entries.set(row, items);
      group.append(row);
    }
    for (const value of values.length ? values : [{}]) add(value);
    const more = node('button', 'link-button', '+ ' + label);
    more.onclick = () => { add(); group.lastChild.querySelector('input').focus(); };
    body.append(group, more);
    return () => [...entries.values()].map((items) => Object.fromEntries(items.map(([key, field]) => [key, field.value()])));
  }
  groupTitle('Работа');
  const organizations = rows('Место работы', jobsOf(person), { name: 'Организация', title: 'Должность' });
  const list = (key, title) => {
    const read = rows(title, person[key].map((value) => ({ value })), { value: title });
    return () => [...new Set(read().map((entry) => entry.value).filter(Boolean))];
  };
  groupTitle('Способы связи');
  const phones = list('phones', 'Телефон');
  const emails = rows('Почта', emailEntries(person.emails, person.emailLabels), { address: 'Почта', label: 'Пометка' });
  const telegram = list('telegram', 'Telegram ID');
  groupTitle('Дополнительно');
  const addresses = list('addresses', 'Адрес');
  const note = input('Заметка', person.note, 1000, true);
  const save = node('button', 'primary', 'Сохранить');
  const error = node('p', 'system-detail');
  error.setAttribute('role', 'status');
  const footer = node('div', 'profile-footer');
  footer.append(error);
  if (inline) {
    const cancel = node('button', 'link-button', 'Отмена');
    cancel.onclick = () => done();
    footer.append(cancel);
  }
  footer.append(save);
  body.append(note.wrap, footer);
  save.onclick = async () => {
    save.disabled = true;
    try {
      const patch = profileChange(person, { given: given.value(), family: family.value(), organizations: organizations(),
        phones: phones(), telegram: telegram(), addresses: addresses(), emails: emails(), note: note.value() });
      if (Object.keys(patch).length) await ctx.updateProfile(person.id, { op: 'update', ...patch });
      await done();
    } catch (e) { error.textContent = e.message; save.disabled = false; }
  };
}
