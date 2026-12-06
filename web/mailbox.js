// E-mail on the System screen (CONCEPT.md §8.5, deploy/EMAIL.md): the mailboxes with their state, the senders the
// directory does not know («писали неизвестные»), «Убрать», and a form to add a box (address, IMAP and SMTP servers,
// login, an app password — sent once, never shown again). `boxDefaults` is pure (tested in node); it also keeps the
// list of boxes for «Написать письмо» (emailtargets.js).

const STATE = { ok: 'работает', login_required: 'нужен вход', error: 'ошибка', silent: 'молчит' };
let known = []; // [{ key, address }] — the boxes, for choosing which one a new letter goes from
export const mailboxes = () => known;

// Usual servers for an address: Gmail, then `imap.<domain>` / `smtp.<domain>` with the standard secure ports.
export function boxDefaults(address) {
  const domain = String(address ?? '').split('@')[1]?.toLowerCase() ?? '';
  if (['gmail.com', 'googlemail.com'].includes(domain)) return { imap_host: 'imap.gmail.com', imap_port: 993, smtp_host: 'smtp.gmail.com', smtp_port: 465 };
  return domain ? { imap_host: `imap.${domain}`, imap_port: 993, smtp_host: `smtp.${domain}`, smtp_port: 465 } : { imap_host: '', imap_port: 993, smtp_host: '', smtp_port: 465 };
}

// Reads the boxes once (the app's start, and after a change here).
export async function loadMailboxes(call) {
  try { known = ((await call('/api/email/accounts')).accounts ?? []).map((item) => ({ key: item.key, address: item.address })); } catch { /* offline or not set up */ }
  return known;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function input(name, label, type = 'text', value = '') {
  const node = Object.assign(document.createElement('input'), { name, type, value: String(value), className: 'details-input' });
  node.setAttribute('aria-label', label);
  node.placeholder = label;
  return node;
}

// The block. ctx: { call(path, init), notify, rerender }.
export async function mailBlock({ call, notify, rerender }) {
  let data;
  try { data = await call('/api/email/accounts'); } catch (error) { return [element('p', 'picker-section', 'Почта'), element('p', 'system-empty', error.message)]; }
  known = data.accounts.map((item) => ({ key: item.key, address: item.address }));
  const nodes = [element('p', 'picker-section', 'Почта')];
  if (!data.accounts.length) nodes.push(element('p', 'system-empty', 'Ящиков нет. Письма людей и компаний из справочника появятся в чатах, ответить можно оттуда же.'));
  for (const box of data.accounts) {
    const row = element('div', 'system-row');
    const state = box.state?.state ?? 'silent';
    row.append(element('span', '', box.address), element('span', `state ${state === 'ok' ? '' : 'failed'}`, STATE[state] ?? state));
    const remove = element('button', 'link-button', 'Убрать'); remove.type = 'button';
    remove.onclick = async () => {
      try { await call(`/api/email/accounts/${box.key}`, { method: 'DELETE' }); notify(`Ящик ${box.address} убран — уже записанные письма остались`); rerender(); }
      catch (error) { notify(error.message); }
    };
    row.append(remove);
    nodes.push(row);
    if (box.state?.detail) nodes.push(element('p', 'system-detail', box.state.detail));
    if (box.unknown?.length) {
      const list = element('details', 'system-journal');
      list.append(Object.assign(element('summary', 'picker-section'), { textContent: `Писали неизвестные: ${box.unknown.length}` }),
        element('p', 'system-detail', 'Их письма не записаны. Добавьте адрес человеку или компании в справочнике — новые письма появятся в чатах.'),
        ...box.unknown.map((item) => element('p', 'system-detail', `${item.address} · писем ${item.count}`)));
      nodes.push(list);
    }
  }
  // The form: the servers are guessed from the address until the owner types them.
  const form = element('form', 'mail-add');
  const address = input('address', 'Адрес ящика', 'email');
  const fields = { imap_host: input('imap_host', 'Сервер IMAP'), imap_port: input('imap_port', 'Порт IMAP', 'number', 993), smtp_host: input('smtp_host', 'Сервер SMTP'),
    smtp_port: input('smtp_port', 'Порт SMTP', 'number', 465), user: input('user', 'Логин (обычно адрес)'), password: input('password', 'Пароль приложения', 'password') };
  fields.password.autocomplete = 'new-password';
  address.oninput = () => {
    const guess = boxDefaults(address.value);
    for (const key of ['imap_host', 'smtp_host']) if (!fields[key].dataset.typed) fields[key].value = guess[key];
    if (!fields.user.dataset.typed) fields.user.value = address.value.trim();
  };
  for (const key of ['imap_host', 'smtp_host', 'user']) fields[key].oninput = () => { fields[key].dataset.typed = '1'; };
  const submit = element('button', 'primary', 'Добавить ящик'); submit.type = 'submit';
  form.append(element('p', 'system-detail', 'Добавить ящик: для Gmail и многих почт нужен «пароль приложения», а не обычный пароль (deploy/EMAIL.md).'),
    address, ...Object.values(fields), submit);
  form.onsubmit = async (event) => {
    event.preventDefault();
    submit.disabled = true;
    const body = { address: address.value.trim(), user: fields.user.value.trim(), password: fields.password.value, imap_host: fields.imap_host.value.trim(),
      imap_port: Number(fields.imap_port.value), smtp_host: fields.smtp_host.value.trim(), smtp_port: Number(fields.smtp_port.value) };
    try { await call('/api/email/accounts', { method: 'POST', body: JSON.stringify(body) }); fields.password.value = ''; notify(`Ящик ${body.address} добавлен — подключаюсь`); rerender(); }
    catch (error) { notify(error.message); submit.disabled = false; }
  };
  nodes.push(form);
  return nodes;
}
