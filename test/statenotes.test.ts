// A connection's state reaches the feed only when it lasts: a short drop writes nothing, a long one a note and then
// «снова работает» (src/server/system.ts, owner 2026-12-30). Fictional sources only.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { temporaryStore } from './helpers.ts';
import { JournalStore } from '../src/store/store.ts';
import { stateChanged } from '../src/server/system.ts';
import { telegramConfig } from '../src/config.ts';
import type { LiveFeed } from '../src/server/live.ts';

const live = { publish: () => {} } as unknown as LiveFeed;

function setup() {
  const { store, directory, cleanup } = temporaryStore();
  const pulse = (state: 'ok' | 'error' | 'silent' | 'login_required', detail: string | null = null) => {
    const previous = store.status.pulse('telegram_by', state, detail, null, new Date().toISOString());
    stateChanged(store, live, 'telegram_by', state, previous, detail);
  };
  const notes = () => store.listEvents({ limit: 50 }).events.filter((item) => item.kind === 'system').map((item) => item.payload.text).reverse();
  return { store, directory, cleanup, pulse, notes };
}

test('a drop shorter than the wait is no note; a lasting one is, then «снова работает»', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const { cleanup, pulse, notes } = setup();
  try {
    const wait = telegramConfig.state_note_after_s.error! * 1000;
    pulse('ok');
    pulse('error', 'нет связи');
    mock.timers.tick(wait / 2);
    pulse('ok');
    mock.timers.tick(wait);
    assert.deepEqual(notes(), [], 'a short drop and the first ok say nothing');
    pulse('error', 'нет связи');
    mock.timers.tick(wait / 2);
    pulse('error', 'нет связи (Bad Gateway)'); // repeated failures keep the one wait
    mock.timers.tick(wait / 2 + 1);
    assert.deepEqual(notes(), ['Telegram BY: ошибка — нет связи (Bad Gateway)']);
    pulse('error', 'нет связи');
    mock.timers.tick(wait * 2);
    pulse('ok');
    assert.deepEqual(notes(), ['Telegram BY: ошибка — нет связи (Bad Gateway)', 'Telegram BY: снова работает'], 'once per outage');
  } finally { mock.timers.reset(); cleanup(); }
});

test('what needs the owner is said at once; the last note survives a restart', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const first = setup();
  let second: JournalStore | null = null;
  try {
    first.pulse('login_required', 'подключите бота');
    assert.deepEqual(first.notes(), ['Telegram BY: нужен вход — подключите бота'], 'no wait');
    second = new JournalStore(first.directory); // a restart: the same journal, nothing kept in memory
    const previous = second.status.pulse('telegram_by', 'ok', null, null, new Date().toISOString());
    stateChanged(second, live, 'telegram_by', 'ok', previous, null);
    assert.deepEqual(first.notes(), ['Telegram BY: нужен вход — подключите бота', 'Telegram BY: снова работает']);
  } finally { mock.timers.reset(); second?.close(); first.cleanup(); }
});
