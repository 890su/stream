// Where the centre's messages come from: media files (a queued blob or /api/media, one object URL each) and
// pages of the journal (/api/events: the latest on refresh, older ones when the reader reaches the end).
import { cacheEvents, getSetting, setSetting } from './db.js';
import { signsInByLink } from './features.js';

export function createMediaLoader() {
  const urls = new Map(); // media id -> object URL, kept for the page lifetime
  return async function load(reference, queued) {
    if (urls.has(reference.media_id)) return urls.get(reference.media_id);
    let blob = queued?.files.find((file) => file.id === reference.media_id)?.blob;
    if (!blob) {
      const response = await fetch(`/api/media/${reference.media_id}`, { headers: { Authorization: `Bearer ${await getSetting('ownerToken')}` } });
      if (!response.ok) throw new Error('Файл пока недоступен. Проверьте сеть и токен');
      blob = await response.blob();
    }
    const url = URL.createObjectURL(blob);
    urls.set(reference.media_id, url);
    return url;
  };
}

// The first read fills the queue back to its start. Older history and missed appends then have
// independent cursors. Neither live messages nor the directory prove that a range is complete.
// The cursors are kept on the device with the journal they describe (2026-12-30): opening the app again asks only
// for what came since, not for the latest page, the whole directory and the pages back to the queue's start.
const CURSOR = 'feedCursor';
const keptCursor = () => getSetting(CURSOR).catch(() => null);
const keepCursor = (value) => setSetting(CURSOR, value).catch(() => {});

export function createPager({ scroller, historyState, notify, render, fillSince = () => null,
  limits = {}, onState = () => {}, request = fetch, save = cacheEvents,
  readToken = () => getSetting('ownerToken'), online = () => navigator.onLine,
  loadCursor = keptCursor, storeCursor = keepCursor }) {
  let before;
  let after;
  let resumed = false;
  let loadingOlder = false;
  let refreshing;
  let again = false;
  let incomplete = false;

  async function read(path, token) {
    const response = await request(path, {
      headers: { Authorization: `Bearer ${token}` }, cache: 'no-store',
      ...(limits.request_timeout_ms ? { signal: AbortSignal.timeout(limits.request_timeout_ms) } : {}),
    });
    if (signsInByLink() && [401, 403].includes(response.status)) window.dispatchEvent(new Event('access-lost')); // account.js says what it means
    if (!response.ok) throw new Error(response.status === 401 && !signsInByLink() ? 'Токен не принят. Откройте настройки' : 'Лента временно недоступна');
    return response.json();
  }

  function page(token, cursor) {
    const params = new URLSearchParams(cursor);
    if (limits.max_page_size) params.set('limit', String(limits.max_page_size));
    return read(`/api/events?${params}`, token);
  }

  const remember = () => storeCursor(after ? { after, before: before ?? null } : null);

  // Older pages down to the queue's start (`fillSince`): at the first read, and when the start moved back since.
  async function fill(token, cursor) {
    const since = fillSince();
    if (cursor && since && Date.parse(cursor) > Date.parse(since)) {
      await render();
      do {
        const older = await page(token, { before: cursor });
        await save(older.events);
        cursor = older.next_before;
      } while (cursor && Date.parse(cursor) > Date.parse(since));
    }
    return cursor;
  }

  async function initial(token) {
    const latest = await read('/api/events', token);
    await save(latest.events);
    const directory = await read('/api/directory', token);
    await save(directory.events);
    before = await fill(token, latest.next_before);
    after = latest.events[0]?.received_at;
    await remember();
  }

  async function catchUp(token) {
    if (!after && !resumed) {
      resumed = true;
      const kept = await loadCursor();
      if (kept?.after) {
        after = kept.after;
        before = await fill(token, kept.before ?? null);
      }
    }
    if (!after) return initial(token);
    for (;;) {
      const newer = await page(token, { after });
      // During a rollback the old server ignores "after" and sends a descending page.
      if (!('next_after' in newer)) return initial(token);
      const last = newer.events.at(-1)?.received_at;
      if ((newer.events.length && !(last > after)) || (newer.next_after && newer.next_after !== last)) {
        throw new Error('Не удалось проверить порядок записей');
      }
      await save(newer.events);
      if (last) { after = last; await remember(); } // durable prefix only: a broken next page resumes right here
      if (!newer.next_after) return;
    }
  }

  async function round() {
    const token = await readToken();
    if (!token || !online()) {
      await render();
      return false;
    }
    onState('loading');
    await catchUp(token);
    await render({ quiet: true });
    if (before && scroller.scrollHeight <= scroller.clientHeight) await loadOlder();
    return true;
  }

  function refresh() {
    // A reconnect may overlap a request started before the subscription. Read once more
    // after that request, or events between its snapshot and the subscription would be missed.
    if (refreshing) { again = true; return refreshing; }
    refreshing = (async () => {
      do {
        again = false;
        try {
          incomplete = !await round();
        } catch (error) {
          incomplete = true;
          notify(error.message);
          await render({ quiet: true });
        }
      } while (again);
      onState(incomplete ? 'incomplete' : 'current');
      return !incomplete;
    })().finally(() => { refreshing = undefined; });
    return refreshing;
  }

  async function loadOlder() {
    if (loadingOlder || !before) return;
    loadingOlder = true;
    historyState.hidden = false;
    historyState.textContent = 'Загружаем раньше…';
    try {
      const token = await readToken();
      if (!token || !online()) return;
      const older = await page(token, { before });
      await save(older.events);
      before = older.next_before;
      await remember();
      await render({ quiet: true });
    } catch (error) { notify(error.message); }
    finally { loadingOlder = false; historyState.hidden = true; }
  }

  // Older pages down to `until` (a received_at): a found message (searchbar.js) is opened at its place, as scrolling would reach it.
  async function loadBack(until) {
    if (!before || !until || Date.parse(before) <= Date.parse(until)) return true;
    const token = await readToken();
    if (!token || !online()) return false;
    loadingOlder = true; // no scroll-driven page in between
    historyState.hidden = false;
    historyState.textContent = 'Загружаем раньше…';
    try {
      while (before && Date.parse(before) > Date.parse(until)) {
        const older = await page(token, { before });
        await save(older.events);
        before = older.next_before;
      }
      await remember();
      await render({ quiet: true });
      return true;
    } catch (error) { notify(error.message); return false; }
    finally { loadingOlder = false; historyState.hidden = true; }
  }

  return { refresh, loadOlder, loadBack, hasOlder: () => Boolean(before), needsRefresh: () => incomplete && !refreshing };
}
