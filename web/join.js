// The entrance of the tasks app (CONCEPT.md §2.16): an invited person opens a one-time link (its code stands after `#`) or types a
// code from their other device; then their name, where the data lie, and the app on the home screen. Nothing is sent before a
// press, so a messenger's preview of the link does not use it up. Stream's own sign-in is the owner's token (settings.js).
import { getSetting, setSetting, forgetJournal, forgetQueue } from './db.js';
import { appTitle } from './features.js';

export const codeFromHash = (hash) => /^#join=([\w-]{20,100})$/.exec(hash ?? '')?.[1] ?? null;
export const showCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;
// The app of shared projects (design 2026-12-25): what was written before as one's own stays on the server and in the download.
export const PRIVACY = 'Задачи и переписка общих проектов хранятся на сервере того, кто вас пригласил. Как администратор сервера он технически имеет доступ к хранилищу. Ваши прежние личные задачи и заметки, если они были, остались там же: в приложении их нет, их можно скачать.';

// How the app gets on the home screen: 'done' — it is there; 'prompt' — the browser can ask; 'ios' — by hand, and its entrance is its
// own; 'menu' — the browser's menu.
export function installWay({ standalone, prompt, agent = '', touch = 0 }) {
  if (standalone) return 'done';
  if (prompt) return 'prompt';
  return /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && touch > 1) ? 'ios' : 'menu';
}

let installPrompt = null;
if (typeof window !== 'undefined') window.addEventListener('beforeinstallprompt', (event) => { event.preventDefault(); installPrompt = event; });

const element = (tag, className, text) => Object.assign(document.createElement(tag), { className: className ?? '', ...(text !== undefined ? { textContent: text } : {}) });
const button = (className, text, onClick) => { const node = element('button', className, text); node.type = 'button'; node.onclick = onClick; return node; };

export async function callApi(path, method = 'GET', body) {
  const token = await getSetting('ownerToken');
  let response;
  try {
    response = await fetch(path, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  } catch { throw new Error('Нет связи. Проверьте интернет и повторите'); }
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(answer.error ?? `Сервер не ответил (${response.status})`), { status: response.status });
  return answer;
}

// The ways onto the home screen, for the entrance and for «Настройки» (account.js).
export function installNodes({ onDone = () => {} } = {}) {
  const way = installWay({ standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true, prompt: installPrompt, agent: navigator.userAgent, touch: navigator.maxTouchPoints });
  if (way === 'done') return [];
  if (way === 'prompt') return [button('primary', 'Установить приложение', async () => { const ask = installPrompt; installPrompt = null; await ask.prompt(); await ask.userChoice.catch(() => null); onDone(); })];
  if (way === 'menu') return [element('p', 'hint', 'Чтобы открывать приложение с главного экрана, выберите в меню браузера «Установить приложение» или «Добавить на главный экран».')];
  const steps = element('ol', 'join-steps');
  for (const text of ['В Safari нажмите «Поделиться» → «На экран „Домой“».', 'Откройте «Задачи» с главного экрана.', 'Введите там код: установленное приложение входит отдельно от браузера.']) steps.append(element('li', '', text));
  return [steps, deviceCodeNode()];
}

// «Показать код»: eight signs for another device, shown until they run out.
export function deviceCodeNode(label = 'Показать код') {
  const box = element('div', 'join-code');
  const ask = async () => {
    show.disabled = true;
    try {
      const { code, expires_at } = await callApi('/api/me/device-code', 'POST', {});
      const until = new Date(expires_at).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
      const value = element('strong', 'join-code-value', showCode(code));
      box.replaceChildren(value, element('p', 'hint', `Действует до ${until}, один раз. Откройте ${location.host} на другом устройстве и введите его.`), button('link-button', 'Новый код', ask));
    } catch (error) { box.replaceChildren(show, element('p', 'join-error', error.message)); } finally { show.disabled = false; }
  };
  const show = button('chip suggest', label, ask);
  box.append(show);
  return box;
}

// Resolves once this device has a token. Over everything, cannot be dismissed.
export async function ensureEntered() {
  const opened = codeFromHash(location.hash);
  if (location.hash.startsWith('#join')) history.replaceState(history.state, '', location.pathname + location.search); // out of the address and the history
  // A link opened on a device that already has a key: should the key turn out dead (account.js), the link is still at hand.
  if (await getSetting('ownerToken')) { if (opened) await setSetting('pendingCode', opened); return; }
  const code = opened ?? await getSetting('pendingCode');
  await setSetting('pendingCode', null);
  const dialog = element('dialog', 'screen join');
  dialog.setAttribute('aria-labelledby', 'join-title');
  dialog.addEventListener('cancel', (event) => event.preventDefault());
  const body = element('div', 'sheet-body join-body');
  dialog.append(body);
  document.body.append(dialog);
  const title = (text) => Object.assign(element('h2', '', text), { id: 'join-title' });
  const draw = (...nodes) => body.replaceChildren(...nodes);

  const entered = await new Promise((resolve) => {
    const error = element('p', 'join-error');
    error.setAttribute('role', 'alert');
    const enter = async (value, press) => {
      press.disabled = true;
      error.textContent = '';
      try {
        const answer = await callApi('/api/join', 'POST', { code: value });
        // Someone else enters on this device: what the one before left unsent is not theirs.
        const before = await getSetting('person');
        if (before && before !== answer.id) { await forgetQueue(); await forgetJournal(); }
        await setSetting('person', answer.id);
        await setSetting('ownerToken', answer.token);
        resolve(answer);
      } catch (problem) { error.textContent = problem.message; press.disabled = false; if (code && problem.status !== undefined) byCode(); }
    };
    const byCode = () => {
      const form = element('form', 'join-form');
      const input = Object.assign(document.createElement('input'), { type: 'text', autocomplete: 'one-time-code', autocapitalize: 'characters', spellcheck: false, maxLength: 12, placeholder: 'ABCD-2345' });
      const label = element('label', '', 'Код с другого устройства');
      label.append(input);
      const press = element('button', 'primary', 'Войти');
      press.type = 'submit';
      form.append(label, error, press);
      form.onsubmit = (event) => { event.preventDefault(); if (input.value.trim()) void enter(input.value, press); else input.focus(); };
      draw(title(appTitle()), element('p', '', 'Сюда входят по приглашению. Откройте ссылку, которую вам прислали.'),
        element('p', 'hint', 'Уже пользуетесь? На том устройстве: ⋮ → «Настройки» → «Подключить устройство».'), form);
    };
    if (code) {
      const press = button('primary', 'Войти', () => enter(code, press));
      draw(title(appTitle()), element('p', '', 'Вас пригласили в общие проекты. Здесь — задачи, которые вам поручили, и переписка по ним.'), element('p', 'hint', PRIVACY), error, press);
    } else byCode();
    dialog.showModal();
  });

  await new Promise((resolve) => {
    const form = element('form', 'join-form');
    const input = Object.assign(document.createElement('input'), { type: 'text', value: entered.name, maxLength: 80, autocomplete: 'name' });
    const label = element('label', '', 'Ваше имя');
    label.append(input);
    const press = element('button', 'primary', 'Начать');
    press.type = 'submit';
    form.append(label, press);
    form.onsubmit = async (event) => {
      event.preventDefault();
      const name = input.value.trim();
      if (!name) { input.focus(); return; }
      press.disabled = true;
      if (name !== entered.name) await callApi('/api/me', 'PUT', { name }).catch(() => {}); // the name can be changed later
      resolve();
    };
    draw(title('Вы вошли'), form, ...(code ? [] : [element('p', 'hint', PRIVACY)]));
    input.focus();
  });
  const install = installNodes({ onDone: () => dialog.close() });
  if (install.length) {
    await new Promise((resolve) => {
      dialog.addEventListener('close', resolve, { once: true });
      draw(title('На главный экран'), ...install, button('link-button', 'Продолжить в браузере', () => dialog.close()));
    });
  } else dialog.close();
  dialog.remove();
}
