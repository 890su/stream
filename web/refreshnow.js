// «Обновить сейчас» in the ⋮ menu (owner, 2026-12-06, Doit.im «both auto and manual sync»): sends the device's queue,
// reconnects the live stream, reloads the journal and asks the server to read the Google calendars again. The automatic
// sync goes on as before; this only does a round at once. Pure orchestration over the given parts (tested in node).
export async function refreshNow({ synchronize, live, feed, notify, token, request = fetch, signal = (name) => window.dispatchEvent(new Event(name)) }) {
  try {
    const sent = await synchronize();
    live.reconnect();
    await feed.refresh();
    const key = await token();
    if (key) await request('/api/google/refresh', { method: 'POST', headers: { Authorization: `Bearer ${key}` } }).catch(() => null);
    signal('calendar-refresh'); // the plan asks for the events again (details.js)
    notify(sent === false ? 'Обновлено, но часть записей ещё ждёт сети' : 'Обновлено');
    return true;
  } catch (error) {
    notify(`Не удалось обновить: ${error.message}`);
    return false;
  }
}
