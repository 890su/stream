// The outbox: queue entries on the device and sync them in order, with retries.
import { listEntries, saveEntry, removeEntry, getSetting, cacheEvents } from './db.js';
import { syncEntries } from './sync.js';
import { refreshShared } from './sharedstore.js';
import { asNote, commentOf } from './given.js';
import { makeTaskChange } from './shared.js';

let active;
let requestTimeoutMs;
let onContactConflict;
async function onGone(entry, message) {
  const words = String(message).replace(/^\d{3} /, '');
  const comment = commentOf(entry.event);
  if (comment?.client) { // an answer to the client refused: the words stay in the task as a note only one sees (tasks app manager, stage 2)
    const note = asNote(entry, crypto.randomUUID());
    await saveEntry(note);
    await saveEntry(makeTaskChange(comment.task, { op: 'update', add: [note.event.id] }));
    onContactConflict?.(`Клиенту не отправлено: ${words}. Текст сохранён заметкой в задаче`);
  } else if (comment) { await saveEntry(asNote(entry, crypto.randomUUID())); onContactConflict?.(`${words}. Он сохранён в ваших заметках`); } else onContactConflict?.(words);
  await refreshShared();
}
export async function enqueue(entry) {
  await saveEntry(entry);
  window.dispatchEvent(new Event('queue-change'));
}

// Sends what is queued. Only a queue that had entries announces `queue-change` (the screen redraws on it): an empty
// queue checked every few seconds must not redraw the screen and throw away what the owner is typing.
export function synchronize() {
  let pending = 0;
  active ??= (async () => {
    pending = (await listEntries()).length;
    if (!pending) return true;
    const run = async () => syncEntries({ list: listEntries, save: saveEntry, remove: removeEntry, onContactConflict, onRouted: () => refreshShared(), onGone }, await getSetting('ownerToken'), fetch,
      (event) => cacheEvents([event]), requestTimeoutMs);
    return navigator.locks ? navigator.locks.request('stream-sync', run) : run();
  })().finally(() => { active = undefined; if (pending) window.dispatchEvent(new Event('queue-change')); });
  return active;
}

export function startSync(config, showError) {
  onContactConflict = showError;
  requestTimeoutMs = config.request_timeout_ms;
  let delay = config.retry_initial_ms;
  let timer;
  let stopped = false;
  let running = false;
  const run = async () => {
    if (running || stopped) return;
    running = true;
    clearTimeout(timer);
    try { delay = await synchronize() ? config.retry_initial_ms : Math.min(delay * 2, config.retry_max_ms); }
    catch (error) { showError(error.message); delay = Math.min(delay * 2, config.retry_max_ms); }
    running = false;
    if (!stopped) timer = setTimeout(run, delay);
  };
  window.addEventListener('online', run);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) run(); });
  run();
  return () => { stopped = true; clearTimeout(timer); };
}
