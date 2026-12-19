// «Уведомления» in «Настройки» of both apps (CONCEPT.md §2.16): this device allows them by a press, the quiet hours are the person's, on all
// their devices. The service worker shows what comes (sw.js), a press on it opens the task.
import { callApi } from './join.js';
import { has } from './features.js';

const element = (tag, className, text) => Object.assign(document.createElement(tag), { className: className ?? '', ...(text !== undefined ? { textContent: text } : {}) });
const button = (className, text, onClick) => { const node = element('button', className, text); node.type = 'button'; node.onclick = onClick; return node; };
const bytes = (key) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));
const sameKey = (subscription, key) => { const own = subscription?.options?.applicationServerKey; return Boolean(own) && String(new Uint8Array(own)) === String(bytes(key)); };

// 'on' · 'off' · 'denied' — the browser forbids them · 'install' — an iPhone allows them only to the app on the home screen · 'none'.
export function pushWay({ supported, permission, subscribed, ios, standalone }) {
  if (!supported) return ios && !standalone ? 'install' : 'none';
  if (permission === 'denied') return 'denied';
  return permission === 'granted' && subscribed ? 'on' : 'off';
}

const registration = () => navigator.serviceWorker.getRegistration();
async function subscription() { return (await (await registration())?.pushManager?.getSubscription()) ?? null; }
async function turnOn(key) {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Браузер не разрешил уведомления');
  const worker = await registration();
  if (!worker) throw new Error('Обновите страницу и повторите');
  let current = await worker.pushManager.getSubscription();
  if (current && !sameKey(current, key)) { await current.unsubscribe(); current = null; } // made for another server key
  current ??= await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
  await callApi('/api/push', 'POST', { subscription: current.toJSON() });
}

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export async function pushNodes({ notify, redraw }) {
  const ios = isIos();
  const supported = canPush();
  let server;
  try { server = await callApi('/api/push'); } catch { return []; } // no network or an older server: nothing to set
  const current = supported ? await subscription().catch(() => null) : null;
  const way = pushWay({ supported, permission: supported ? Notification.permission : null, subscribed: Boolean(current) && sameKey(current, server.key), ios, standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true });
  const act = (run, done) => async () => { try { await run(); if (done) notify(done); redraw(); } catch (error) { notify(error.message); } };
  const chats = has('chat') ? 'новые сообщения личных чатов, ' : ''; // src/push/chatnotices.ts
  const nodes = [element('p', 'hint', { on: `На этом устройстве включены: ${chats}напоминания, поручения, ответы, комментарии и проверка.`, off: `${chats ? 'Новые сообщения, п' : 'П'}оручения, ответы и комментарии придут, даже когда приложение закрыто.`,
    denied: 'Браузер запретил уведомления. Разрешите их в настройках сайта и откройте этот экран снова.', install: 'На iPhone уведомления работают в приложении на главном экране: «Поделиться» → «На экран „Домой“».', none: 'Этот браузер не умеет показывать уведомления.' }[way])];
  if (way === 'off') nodes.push(button('primary', 'Включить уведомления', act(() => turnOn(server.key), 'Уведомления включены')));
  if (way === 'on') nodes.push(button('link-button', 'Выключить на этом устройстве', act(async () => { await callApi('/api/push', 'POST', { remove: current.endpoint }); await current.unsubscribe(); }, 'Уведомления выключены')));
  if (way !== 'on' && !server.devices) return nodes;
  const { quiet } = server;
  const save = (next) => act(() => callApi('/api/push', 'POST', { quiet: { ...quiet, ...next, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || quiet.tz } }))();
  const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: quiet.on });
  box.onchange = () => save({ on: box.checked });
  const label = element('label', 'quiet-switch');
  label.append(box, element('span', '', 'Тихие часы: ждать до утра'));
  nodes.push(label);
  if (quiet.on) {
    const row = element('div', 'quiet-hours');
    for (const [key, title] of [['from', 'с'], ['to', 'до']]) {
      const input = Object.assign(document.createElement('input'), { type: 'time', value: quiet[key], required: true });
      input.setAttribute('aria-label', `Тихие часы ${title}`);
      input.onchange = () => { if (input.value) save({ [key]: input.value }); };
      row.append(element('span', '', title), input);
    }
    nodes.push(row);
  }
  return nodes;
}

// The section of «Настройки», drawn anew each time they open.
export function setupPush({ box, dialog, notify }) {
  const draw = async () => { const nodes = await pushNodes({ notify, redraw: draw }); box.hidden = !nodes.length; box.replaceChildren(...(nodes.length ? [element('h3', 'settings-section', 'Уведомления'), ...nodes] : [])); };
  new MutationObserver(() => { if (dialog.open) void draw(); }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
}
// Under the reminders of a task: this device does not ring yet. An empty node when there is nothing to say.
export function reminderHint({ notify }) {
  const box = element('p', 'hint te-push-hint');
  box.hidden = true;
  void (async () => {
    const ios = isIos();
    const supported = canPush();
    const server = await callApi('/api/push').catch(() => null);
    const current = supported ? await subscription().catch(() => null) : null;
    const way = pushWay({ supported, permission: supported ? Notification.permission : null, subscribed: Boolean(current) && sameKey(current, server?.key ?? ''), ios, standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true });
    if (!server || way === 'on' || (way !== 'off' && server.devices)) return;
    box.hidden = false;
    if (way === 'off') box.append('На этом устройстве уведомления выключены. ', button('link-button', 'Включить', async () => { try { await turnOn(server.key); notify('Уведомления включены'); box.hidden = true; } catch (error) { notify(error.message); } }));
    else box.append('Напоминание некуда прислать: включите уведомления в ⋮ → «Настройки» на телефоне.');
  })();
  return box;
}
// The server rings reminders and counts repeats by the person's clock: told when this device has another one.
export async function tellZone() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const server = tz ? await callApi('/api/push').catch(() => null) : null;
  if (server && server.quiet?.tz !== tz) await callApi('/api/push', 'POST', { tz }).catch(() => {});
}
// Another person entered or the token changed: the address of this browser is told again, so it is theirs from now on.
export async function renewPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || Notification.permission !== 'granted') return;
  const current = await subscription().catch(() => null);
  if (current) await callApi('/api/push', 'POST', { subscription: current.toJSON() }).catch(() => {});
}
