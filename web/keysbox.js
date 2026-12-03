// Keys on the System screen (owner, 2026-11-21: connections set up in the app, like WhatsApp): the Google client and
// the Telegram bot tokens. A key is entered in a hidden field and never comes back — the row says only where it is set
// and its last four characters; «Заменить» opens the field again, «Удалить» drops the app's key (a .env one then works
// again). The server applies a key at once (src/secrets.ts). keyFacts is pure (tested in node).

export function keyFacts(item) {
  const status = !item.set ? 'не задан' : `задан ${item.source === 'app' ? 'на «Системе»' : 'в .env на сервере'}${item.tail ? `, …${item.tail}` : ''}`;
  return { status, editable: !item.set, removable: item.set && item.source === 'app' };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(className, text, onClick) {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onClick;
  return node;
}

// Sends the cloud password and says what happens: checking → accepted (until Telegram stops asking) or why not.
// True — it was taken, the screen can be redrawn. `say(text, failed)`; tested in node.
export async function sendPassword(account, password, { call, say, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), tries = 10 }) {
  say('Проверяю пароль…');
  try { await call(`/api/telegram-user/${account}/password`, { method: 'POST', body: JSON.stringify({ password }) }); }
  catch (error) { say(error.message, true); return false; }
  say('Пароль принят — вхожу в Telegram…');
  for (let attempt = 0; attempt < tries; attempt += 1) {
    await wait(1500);
    const asked = await call('/api/system').then((data) => data.sources.find((item) => item.source === `telegram_user_${account}`)?.info?.password, () => true);
    if (!asked) break;
  }
  return true;
}

// The cloud password of an account's own Telegram session (CONCEPT.md §8.2.1): typed once while Telegram asks for it,
// sent only to the session (it is not kept anywhere); the answer stands under the field. ctx: { call, rerender }.
export function passwordRow(account, { call, rerender }) {
  const box = element('div');
  const form = element('form', 'system-key-form');
  const input = Object.assign(document.createElement('input'), { type: 'password', autocomplete: 'off', spellcheck: false, placeholder: 'Облачный пароль Telegram' });
  input.setAttribute('aria-label', 'Облачный пароль Telegram');
  const enter = button('link-button', 'Войти', () => form.requestSubmit());
  form.append(input, enter);
  const status = element('p', 'system-detail system-answer');
  status.setAttribute('role', 'status');
  status.hidden = true;
  const say = (text, failed = false) => { status.textContent = text; status.classList.toggle('failed', failed); status.hidden = false; };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (!input.value || enter.disabled) return;
    enter.disabled = true;
    const taken = await sendPassword(account, input.value, { call, say });
    enter.disabled = false;
    if (!taken) { input.focus(); return; }
    input.value = '';
    rerender();
  };
  box.append(form, status);
  return box;
}

// Rows for the keys of `groups` (e.g. ['google'], ['telegram:by']). ctx: { call, notify, rerender }.
export async function keyRows(groups, { call, notify, rerender }) {
  let list;
  try { list = (await call('/api/secrets')).secrets; } catch { return []; } // a server without the key store: .env only
  return list.filter((item) => groups.includes(item.group)).map((item) => {
    const facts = keyFacts(item);
    const row = element('div', 'system-key');
    const head = element('div', 'system-row');
    head.append(element('span', '', item.title), element('span', `state ${item.set ? '' : 'failed'}`, facts.status));
    const form = element('form', 'system-key-form');
    const input = Object.assign(document.createElement('input'), { type: 'password', autocomplete: 'off', spellcheck: false, placeholder: item.title });
    input.setAttribute('aria-label', item.title);
    form.append(input, button('link-button', 'Сохранить', () => form.requestSubmit()));
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (!input.value.trim()) return;
      try {
        await call(`/api/secrets/${item.name}`, { method: 'PUT', body: JSON.stringify({ value: input.value }) });
        input.value = '';
        notify(`${item.title}: сохранён, работает сразу`);
        rerender();
      } catch (error) { notify(error.message); }
    };
    form.hidden = !facts.editable;
    if (!facts.editable) head.append(button('link-button', 'Заменить', () => { form.hidden = !form.hidden; if (!form.hidden) input.focus(); }));
    if (facts.removable) head.append(button('link-button', 'Удалить', async () => {
      if (!confirm(`Удалить «${item.title}» из Stream?`)) return;
      try { await call(`/api/secrets/${item.name}`, { method: 'DELETE' }); notify('Ключ удалён'); rerender(); } catch (error) { notify(error.message); }
    }));
    row.append(head, form);
    return row;
  });
}
