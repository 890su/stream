// «Обновить сейчас» in the ⋮ menu (owner, 2026-12-06, Doit.im «both auto and manual sync»): sends the device's queue,
// reconnects the live stream, reloads the journal and asks the server to read the Google calendars again. The automatic
// sync goes on as before; this only does a round at once. Pure orchestration over the given parts (tested in node).
import { has } from './features.js';

export async function refreshNow({ synchronize, live, feed, notify, token, request = fetch, signal = (name) => window.dispatchEvent(new Event(name)) }) {
  try {
    const sent = await synchronize();
    live.reconnect();
    if (await feed.refresh() === false) {
      notify('Лента не обновлена. Проверьте сеть и доступ');
      return false;
    }
    if (!has('google')) { notify(sent === false ? 'Обновлено, но часть записей ещё ждёт сети' : 'Обновлено'); return true; }
    const key = await token();
    const calendar = key && await request('/api/google/refresh', { method: 'POST', headers: { Authorization: `Bearer ${key}` } }).catch(() => null);
    signal('calendar-refresh'); // the plan asks for the events again (details.js)
    if (!calendar?.ok) {
      notify(sent === false ? 'Часть записей ждёт отправки, календарь не обновлён' : 'Лента обновлена, календарь недоступен');
      return false;
    }
    notify(sent === false ? 'Обновлено, но часть записей ещё ждёт сети' : 'Обновлено');
    return true;
  } catch (error) {
    notify(`Не удалось обновить: ${error.message}`);
    return false;
  }
}
