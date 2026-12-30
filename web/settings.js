// The status of the network and the outbox — in the window's title (owner, 2026-12-30), and a line under the top bar's name only
// while something is not right; ⋮ at the end of the sections — a menu (Настройки · Обновить сейчас · Лента · archived messages;
// review step 4, 2026-12-01), the «Настройки» screen (quiet days before a read conversation is archived; how channels look; the owner
// token and copying it to another device), filter reset, and the service worker registration with update handling.
import { getSetting, setSetting } from './db.js';
import { synchronize } from './outbox.js';
import { popMenu } from './popmenu.js';
import { has, signsInByLink, appTitle } from './features.js';

const $ = (selector) => document.querySelector(selector);

function plural(count, one, few, many) {
  const mod10 = count % 10, mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  return mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? few : many;
}

export function setupStatus() {
  const line = $('#network');
  const queueCount = $('#queue-count');
  let queue = { total: 0, failed: 0 };
  let said = ''; // what this put before the window's own title
  const update = () => {
    const { total, failed, sync } = queue;
    const waiting = `${total} ${plural(total, 'запись ждёт', 'записи ждут', 'записей ждут')}`;
    const fine = navigator.onLine && !total && sync !== 'incomplete';
    line.classList.toggle('online', fine);
    line.textContent = !navigator.onLine ? (total ? `нет сети · ${total}` : 'нет сети')
      : failed ? `не ушло: ${failed}` : sync === 'incomplete' ? 'сбой ленты'
      : total ? `отправка: ${total}` : sync === 'loading' ? 'загрузка…' : 'в сети';
    line.title = !navigator.onLine ? (total ? `Нет сети · ${waiting} на телефоне` : 'Нет сети · записи сохранятся на телефоне')
      : failed ? `Не отправлено: ${failed}` : sync === 'incomplete' ? 'Лента не обновлена. Повторить можно через меню'
      : line.textContent;
    line.setAttribute('aria-label', line.title);
    const title = String(document.title ?? '');
    const base = title.startsWith(said) ? title.slice(said.length) : title;
    said = fine && sync !== 'loading' ? '' : `${line.textContent} · `;
    document.title = said + base;
    queueCount.textContent = total ? `На телефоне: ${waiting} отправки.` : 'Все записи отправлены.';
  };
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();
  return (next) => { queue = { ...queue, ...next }; update(); };
}

export async function setupSettings(config, feed, onToken, { notify, drawer, system, updateFilter, openFeed, refreshNow = async () => {} }) {
  const dialog = $('#settings');
  // Archived messages and topics shown in the feed and in the drawer (⋮, before 2026-12-30 a button of the top bar). Off by default.
  const showArchive = async (on) => { await feed.setShowArchive(on); drawer()?.render(); };
  if (await getSetting('showArchive')) await showArchive(true);
  const toggleArchive = async () => { const on = !feed.showArchive(); await setSetting('showArchive', on); await showArchive(on); };
  // Tag filter reset, shown while the feed is filtered (drawer.js).
  $('#filter-reset').onclick = async () => { await feed.setSourceFilter(null); await feed.setTagFilter([]); updateFilter(); drawer()?.render(); };
  // The colour theme (theme.js): the system's, light or dark.
  const themeButtons = [...document.querySelectorAll('#theme-choice [data-theme-mode]')];
  const showTheme = () => { const mode = window.streamTheme?.get() ?? 'auto'; for (const button of themeButtons) button.setAttribute('aria-pressed', String(button.dataset.themeMode === mode)); };
  for (const button of themeButtons) button.onclick = () => { window.streamTheme?.set(button.dataset.themeMode); showTheme(); };
  showTheme();
  const input = $('#owner-token');
  input.minLength = config.min_owner_token_length;
  // Moving to another device (a computer): copy this device's token; it is never shown on screen.
  const copy = $('#token-copy');
  copy.hidden = !(await getSetting('ownerToken'));
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(await getSetting('ownerToken')); notify('Токен скопирован. На другом устройстве: ⋮ → Доступ → вставьте → «Сохранить»'); }
    catch { notify('Не удалось скопировать: браузер не дал доступ к буферу обмена'); }
  };
  // Quiet days before a read conversation leaves the queue (CONCEPT.md §2.5). Saved on the server, then redrawn.
  const days = $('#archive-read-days');
  const savedDays = () => (Number.isInteger(config.conversations?.queue?.archive_read_days) ? config.conversations.queue.archive_read_days : 3);
  days.value = String(savedDays());
  days.onkeydown = (event) => { if (event.key === 'Enter') { event.preventDefault(); days.blur(); } };
  days.onchange = async () => {
    const raw = days.value.trim();
    const value = Number(raw);
    if (raw === '' || !Number.isInteger(value) || value < 0 || value > 30) { notify('Нужно число дней от 0 до 30'); days.value = String(savedDays()); return; }
    try {
      const response = await fetch('/api/settings/archive-read-days', { method: 'POST', body: JSON.stringify({ value }),
        headers: { Authorization: `Bearer ${await getSetting('ownerToken')}`, 'Content-Type': 'application/json' } });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? 'Не удалось сохранить');
      config.conversations = { ...config.conversations, queue: { ...config.conversations?.queue, archive_read_days: value } };
      await feed.render();
    } catch (error) { notify(error.message); days.value = String(savedDays()); }
  };
  // ⋮ — in the left column's sections on a wide screen, in the bottom bar on a phone (bottomnav.js draws it).
  const openMenu = (anchor) => popMenu(anchor, [
    { icon: 'gear', label: 'Настройки', run: () => { if (has('system')) system().open({ top: true }); else dialog.showModal(); } },
    // Manual sync beside the automatic one (Doit.im «Cloud Sync», owner 2026-12-06): the device's queue, the journal,
    // the calendar.
    { icon: 'cloud', label: 'Обновить сейчас', hint: 'отправить и получить всё', run: () => refreshNow() },
    ...(has('chat') ? [{ icon: 'list', label: 'Лента', hint: 'все записи подряд', run: () => openFeed() },
      { icon: 'archive', label: feed.showArchive() ? 'Скрыть архивные сообщения' : 'Показать архивные сообщения', run: () => toggleArchive() }] : []),
  ]);
  document.addEventListener('click', (event) => { const anchor = event.target.closest?.('.app-menu-button'); if (anchor) openMenu(anchor); });
  $('#settings-close').onclick = () => dialog.close();
  $('#token-form').onsubmit = async (event) => {
    event.preventDefault();
    if (signsInByLink()) return;
    const value = input.value.trim();
    if (value.length < config.min_owner_token_length) { notify(`Токен должен быть не короче ${config.min_owner_token_length} символов`); return; }
    try {
      await setSetting('ownerToken', value);
      input.value = '';
      dialog.close();
      copy.hidden = false;
      notify('Токен сохранён на этом устройстве');
      onToken();
      await synchronize();
      await feed.refresh();
    } catch (error) { notify(error.message); }
  };
  if (!signsInByLink() && !(await getSetting('ownerToken'))) dialog.showModal();
}

export async function registerWorker(feed, composer, notify) {
  if (!('serviceWorker' in navigator)) return;
  // A new version takes over at once (skipWaiting); reload into it unless the owner is in the middle of something.
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    if (composer.busy()) notify(`${appTitle()}: есть обновление. Новая версия откроется после отправки`);
    else location.reload();
  });
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.task) window.dispatchEvent(new CustomEvent('open-task', { detail: event.data.task })); // a pressed notification (sw.js)
    if (event.data?.chat) window.dispatchEvent(new CustomEvent('open-chat', { detail: event.data.chat }));
    synchronize().catch((error) => notify(error.message)).finally(() => feed.render({ bottom: true }));
  });
  // A failed registration must not stop the outbox: queued entries still sync while the page is open.
  try {
    // updateViaCache 'none': update checks never trust an HTTP or CDN cache.
    const registration = await navigator.serviceWorker.register('/sw.js', { type: 'module', updateViaCache: 'none' });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) registration.update().catch(() => {}); });
  } catch (error) {
    notify(`Офлайн-режим и «Поделиться» недоступны: ${error.message}. Записи отправляются, пока приложение открыто`);
  }
}
