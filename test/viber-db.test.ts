// Viber's database row → a message for the bridge (deploy/desktop/bin/viber_db.py, 2026-12-10: messages are read
// from Viber's own base instead of notifications and the chat window). Runs the Python module on fictional rows;
// skipped where no Python is installed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../deploy/desktop/bin/', import.meta.url));
const python = ['python3', 'python'].find((name) => spawnSync(name, ['--version']).status === 0);
const NOW = 1_800_000_000;

// message_of(row, state) with a fake upload; prints [verdict, message, state].
function of(row: Record<string, unknown>, state: Record<string, unknown> = {}): [string, any, any] {
  const script = `import sys, json\nsys.path.insert(0, sys.argv[1])\nimport viber_db as vd\ndata = json.load(sys.stdin)
up = lambda path: {'media_id': 'f' * 64, 'mime': 'image/jpeg'}
verdict, message = vd.message_of(data['row'], data['state'], up, ${NOW})
print(json.dumps([verdict, message, data['state']], ensure_ascii=False))`;
  const done = spawnSync(python!, ['-c', script, BIN], { input: JSON.stringify({ row, state }), encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(done.status, 0, done.stderr);
  return JSON.parse(done.stdout.trim().split('\n').at(-1)!);
}

const row = (extra: Record<string, unknown> = {}) => ({ id: 500, token: 7001, ts: (NOW - 60) * 1000, dir: 0, type: 0, mt: 1, body: 'Добрый день',
  path: null, chat_token: null, chat_name: null, sender: 'Пётр', peer_phone: '+375290000001', peer_name: 'Пётр', others: 1, ...extra });

test('a message in a chat with one person: their phone, exact time, the key of Viber\'s token', { skip: !python }, () => {
  const [verdict, message] = of(row());
  assert.equal(verdict, 'post');
  assert.deepEqual(message, { key: 'db|7001', text: 'Добрый день', received_at: new Date((NOW - 60) * 1000).toISOString().replace('.000Z', '+00:00'), chat: 'Пётр', phone: '+375290000001' });
  assert.equal(of(row({ peer_name: '\u2068Пётр\u2069' }))[1].chat, 'Пётр', 'Viber\'s invisible isolates are not part of the name');
  const [, mine] = of(row({ dir: 1 }));
  assert.equal(mine.mine, true, 'typed on my phone: mine, in the same chat');
  assert.equal(mine.phone, '+375290000001');
});

test('a group: the chat by its name, the sender before the text; my notes and calls are skipped', { skip: !python }, () => {
  const [, group] = of(row({ chat_token: 'g1', chat_name: 'Соседи', others: 5, peer_phone: '+375290000009' }));
  assert.deepEqual([group.chat, group.group, group.text, group.phone], ['Соседи', true, 'Пётр: Добрый день', undefined]);
  assert.equal(of(row({ others: 0 }))[0], 'skip', '«Мои заметки»');
  assert.equal(of(row({ type: 1, mt: null, body: null }))[0], 'skip', 'a call');
  assert.equal(of(row({ mt: 72, body: null }))[0], 'skip', 'a service row');
});

test('a photo still downloading waits; later without the file it comes with a label', { skip: !python }, () => {
  assert.equal(of(row({ mt: 2, body: '', ts: (NOW - 10) * 1000 }))[0], 'wait');
  const [verdict, late] = of(row({ mt: 2, body: '', ts: (NOW - 600) * 1000 }));
  assert.equal(verdict, 'post');
  assert.equal(late.text, '📷 Фото');
  assert.equal(late.media, undefined);
});

test('a file Viber did not download is named, not called a voice message (type 11, 2026-12-19)', { skip: !python }, () => {
  const info = JSON.stringify({ ContentType: 'file', fileInfo: { FileName: '\u2068Акт сверки.pdf\u2069', FileExt: 'pdf', FileSize: 245_760 } });
  const [verdict, file] = of(row({ dir: 1, mt: 11, body: '', info, ts: (NOW - 600) * 1000 }));
  assert.equal(verdict, 'post');
  assert.equal(file.text, '📎 Акт сверки.pdf · 240 КБ');
  assert.equal(of(row({ mt: 11, body: '', info: JSON.stringify({ FileName: 'Счёт.pdf', FileSize: 3_250_000 }), ts: (NOW - 600) * 1000 }))[1].text, '📎 Счёт.pdf · 3,1 МБ');
  assert.equal(of(row({ mt: 11, body: '', info: 'not json', ts: (NOW - 600) * 1000 }))[1].text, '📎 Файл');
});

test('my reply sent from Stream is not posted again; catching-up rows are marked backfill', { skip: !python }, () => {
  const state = { db_sent: [{ phone: '+375290000001', text: 'Цены прежние', at: NOW - 30 }], db_backfill_to: 600 };
  const [verdict, , after] = of(row({ dir: 1, body: 'Цены прежние', ts: (NOW - 20) * 1000 }), state);
  assert.equal(verdict, 'skip');
  assert.deepEqual(after.db_sent, [], 'matched once');
  const [, caught] = of(row(), { db_backfill_to: 600 });
  assert.equal(caught.backfill, true);
  assert.equal(of(row({ id: 601 }), { db_backfill_to: 600 })[1].backfill, undefined);
});

test('a reply sent from Stream, found in the base, gives Stream its token for the action', { skip: !python }, () => {
  const state = { db_sent: [{ phone: '+375290000001', text: 'Цены прежние', at: NOW - 30, action: 'a1' }] };
  const [verdict, sent] = of(row({ dir: 1, token: 7009, body: 'Цены прежние', ts: (NOW - 20) * 1000 }), state);
  assert.deepEqual([verdict, sent], ['sent', { action: 'a1', key: 'db|7009' }]);
});

// viber_reads.step with a fake base (`rows` by query) and a fake Stream; prints [posted bodies, state].
function reads(base: Record<string, unknown[]>, state: Record<string, unknown>, status = 200): [any[], any] {
  const script = `import sys, json\nsys.path.insert(0, sys.argv[1])\nimport viber_reads as vr\ndata = json.load(sys.stdin)
def query(sql, *binds):
    key = 'chats' if sql == vr.CHATS else 'newest' if 'ORDER BY x.Token' in sql else 'mine'
    return data['base'][key]
posted = []
def api(path, body):
    posted.append([path, body])
    return data['status'], None
vr.step(data['state'], query, api, lambda *a: None, ${NOW})
print(json.dumps([posted, data['state']], ensure_ascii=False))`;
  const done = spawnSync(python!, ['-c', script, BIN], { input: JSON.stringify({ base, state, status }), encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(done.status, 0, done.stderr);
  return JSON.parse(done.stdout.trim().split('\n').at(-1)!);
}

test('read marks from the base: a moved chat names its newest read message and my messages seen; unchanged chats are quiet', { skip: !python }, () => {
  const base = {
    chats: [{ chat: 1, r: 7005, s: 7004 }, { chat: 2, r: 8001, s: 0 }],
    newest: [{ chat: 1, token: 7003, id: 400, ts: (NOW - 60) * 1000 }, { chat: 2, token: 8001, id: 900, ts: (NOW - 60) * 1000 }],
    mine: [{ chat: 1, token: 7004, id: 401 }, { chat: 1, token: 7002, id: 399 }],
  };
  const [posted, state] = reads(base, { db_last: 500, db_reads: { 1: [7000, 7002] }, db_reads_ready: true });
  assert.deepEqual(posted, [['reads', { read: ['db|7003'], seen: ['db|7004'] }]], 'only my message after the last seen mark; chat 2 waits for its message');
  assert.deepEqual(state.db_reads, { 1: [7005, 7004] }, 'chat 2 is not remembered: tried again once its message is posted');
  const [again] = reads({ ...base, chats: [base.chats[0]!] }, state);
  assert.deepEqual(again, [], 'nothing moved: nothing sent');
  const [, failed] = reads(base, { db_last: 500, db_reads: {}, db_reads_ready: true }, 503);
  assert.deepEqual(failed.db_reads, {}, 'Stream did not take it: again next round');
});

test('the first pass remembers chats read long ago without telling Stream, and ends when nothing is left', { skip: !python }, () => {
  const base = { chats: [{ chat: 3, r: 9001, s: 0 }], newest: [{ chat: 3, token: 9001, id: 10, ts: (NOW - 90 * 86400) * 1000 }], mine: [] };
  const [posted, state] = reads(base, { db_last: 500 });
  assert.deepEqual(posted, []);
  assert.deepEqual(state.db_reads, { 3: [9001, 0] });
  const [, after] = reads(base, state);
  assert.equal(after.db_reads_ready, true);
});
