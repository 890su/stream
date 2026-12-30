// IndexedDB on the device: settings, the outbox queue and the cached journal.
import { isMark } from './marks.js';

let connection;

function open() {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('stream', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('outbox', { keyPath: 'event.id' });
      db.createObjectStore('settings', { keyPath: 'key' });
      db.createObjectStore('feed', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { connection = undefined; reject(request.error); };
    request.onblocked = () => { connection = undefined; reject(new Error('Закройте другие окна Stream и повторите')); };
  });
  return connection;
}

export async function transact(storeName, mode, operation) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const request = operation(transaction.objectStore(storeName));
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error('Не удалось сохранить запись на устройстве'));
  });
}

export const listEntries = () => transact('outbox', 'readonly', (store) => store.getAll());
export const saveEntry = (entry) => transact('outbox', 'readwrite', (store) => store.put(entry));
export const removeEntry = (id) => transact('outbox', 'readwrite', (store) => store.delete(id));
export const getSetting = async (key) => (await transact('settings', 'readonly', (store) => store.get(key)))?.value;
export const setSetting = (key, value) => transact('settings', 'readwrite', (store) => store.put({ key, value }));
// The cached journal in memory: read from the device once, then kept in step by cacheEvents — the only writer of
// the feed store. Every redraw reads it; getAll of the whole journal each time made opening a conversation slow.
let memory;
const loaded = () => (memory ??= transact('feed', 'readonly', (store) => store.getAll())
  .then((list) => new Map(list.map((event) => [event.id, event])), (error) => { memory = undefined; throw error; }));
// The journal's generation grows only for new data, so a redraw knows whether what it derived is still true
// (feedmodel.js) without copying the journal; `events()` copies it only when asked. New marks (marks.js: read marks,
// receipts, outcomes of sending) do not change it: they are listed in `marks`, in arrival order, and the model adds
// the ones it has not seen onto what it built.
let generation = 0;
const marks = [];
export async function cachedJournal() {
  const map = await loaded();
  return { generation, events: () => [...map.values()], marks };
}
export async function cacheEvents(events) {
  if (!events.length) return;
  const copy = await loaded();
  // Authoritative events are immutable. SSE and HTTP can both deliver the same event.
  const fresh = events.filter((event) => !event.received_at || copy.get(event.id)?.received_at !== event.received_at);
  if (!fresh.length) return;
  await transact('feed', 'readwrite', (store) => { for (const event of fresh) store.put(event); });
  for (const event of fresh) copy.set(event.id, event);
  const others = fresh.filter((event) => !isMark(event));
  marks.push(...fresh.filter(isMark));
  if (others.length) generation += 1;
}
// Another person enters on this device, or it may no longer read the journal (the tasks app, account.js): nothing of it stays.
export async function forgetJournal() {
  await transact('feed', 'readwrite', (store) => store.clear());
  (await loaded()).clear();
  marks.length = 0;
  await setSetting('shared', null); // the tasks others gave (sharedstore.js)
  await setSetting('feedCursor', null); // where the journal's pages stop (feedpage.js): nothing of it is here now
  generation += 1;
}
export const forgetQueue = () => transact('outbox', 'readwrite', (store) => store.clear());
