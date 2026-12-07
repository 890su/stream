// Which Viber chat the bridge reads for my phone-typed messages (deploy/desktop/bin/viber_outgoing.py, 2026-12-07:
// reads were kept by phone but looked up by name, so the sweep read only the newest chat, and one chat that did not
// open stopped all reading for a night). Runs the Python module; skipped where no Python is installed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../deploy/desktop/bin/', import.meta.url));
const python = ['python3', 'python'].find((name) => spawnSync(name, ['--version']).status === 0);

// Runs `code` with the module imported as `vo`; its last printed line is JSON.
function run(code: string, input: unknown): any {
  const script = `import sys, json\nsys.path.insert(0, sys.argv[1])\nimport viber_outgoing as vo\ndata = json.load(sys.stdin)\n${code}`;
  const done = spawnSync(python!, ['-c', script, BIN], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(done.status, 0, done.stderr);
  return JSON.parse(done.stdout.trim().split('\n').at(-1)!);
}

const NOW = 1_800_000_000;
const pick = (state: unknown) => run('print(json.dumps(vo.pick(data, ' + NOW + ')))', state);
const chat = (minutesAgo: number, phone = '+48600100200') => ({ at: NOW - minutesAgo * 60, phone });

test('a chat read by its phone counts as read: the sweep goes on to the next one', { skip: !python }, () => {
  const state = {
    out_sweep_at: NOW - 600,
    out_recent: { 'Анна': chat(20, '+48600100201'), 'Борис': chat(30, '+48600100202') },
    out_read: { '+48600100201': NOW - 600 },
  };
  assert.deepEqual(pick(state), ['Борис', '+48600100202']);
});

test('a chat that did not open waits and does not hold the others up', { skip: !python }, () => {
  const state = {
    out_sweep_at: NOW - 600,
    out_recent: { 'Группа': chat(10, '+48600100203'), 'Анна': chat(40, '+48600100201') },
    out_failed: { '+48600100203': NOW - 600 },
  };
  assert.deepEqual(pick(state), ['Анна', '+48600100201']);
  state.out_failed['+48600100203'] = NOW - 3 * 3600;
  assert.deepEqual(pick(state), ['Группа', '+48600100203'], 'tried again two hours later');
});

test('a new message waits for my reply; an answered chat is looked at again an hour later', { skip: !python }, () => {
  const fresh = { out_sweep_at: NOW - 600, out_recent: { 'Анна': chat(2) } };
  assert.equal(pick(fresh), null, 'two minutes: I may not have answered yet');
  const read = { out_sweep_at: NOW - 600, out_recent: { 'Анна': chat(90) }, out_read: { 'Анна': NOW - 30 * 60 } };
  assert.equal(pick(read), null, 'read half an hour ago, nothing new');
  read.out_read['Анна'] = NOW - 70 * 60;
  assert.deepEqual(pick(read), ['Анна', '+48600100200']);
  const old = { out_sweep_at: NOW - 600, out_recent: { 'Анна': chat(13 * 60) }, out_read: { 'Анна': NOW - 5 * 3600 } };
  assert.equal(pick(old), null, 'a chat quiet for half a day is not opened again');
});

test('one chat per sweep interval; a chat that wrote goes before a look again', { skip: !python }, () => {
  const state = {
    out_sweep_at: NOW - 60,
    out_recent: { 'Анна': chat(20, '+48600100201'), 'Борис': chat(200, '+48600100202') },
    out_read: { '+48600100202': NOW - 2 * 3600 },
  };
  assert.equal(pick(state), null, 'the last chat was opened a minute ago');
  state.out_sweep_at = NOW - 600;
  assert.deepEqual(pick(state), ['Анна', '+48600100201']);
});

test('searched by phone, another chat came up: the chat is read by its name', { skip: !python }, () => {
  const out = run(`
calls = []
def fake(who):
    calls.append(who)
    if who.startswith('+'):
        return 3, '', 'opened chat "Другой" does not match'
    return 0, json.dumps({'text': 'Буду в 15:00', 'time': '10:05', 'chat': 'Анна', 'phone': ''}) + '\\n', ''
posted = []
api = lambda path, body: (posted.append(body), (201, None))[1]
state = {}
count = vo._read_chat(api, state, '+48600100201', '+48600100201', lambda *a: None, name='Анна', run=fake)
print(json.dumps({'calls': calls, 'count': count, 'phone': posted[0].get('phone'), 'read': sorted(state['out_read'])}))`, {});
  assert.deepEqual(out.calls, ['+48600100201', 'Анна']);
  assert.equal(out.count, 1);
  assert.equal(out.phone, '+48600100201', 'the message stays in the number\'s conversation');
  assert.deepEqual(out.read, ['+48600100201', 'Анна']);
});

test('a chat that opens neither way is marked failed, not read', { skip: !python }, () => {
  const out = run(`
state = {}
count = vo._read_chat(lambda *a: (201, None), state, '+48600100201', '+48600100201', lambda *a: None, name='Анна', run=lambda who: (3, '', 'no'))
print(json.dumps({'count': count, 'failed': sorted(state['out_failed']), 'read': state.get('out_read')}))`, {});
  assert.equal(out.count, null);
  assert.deepEqual(out.failed, ['+48600100201', 'Анна']);
  assert.equal(out.read, null);
});

test('Viber not ready (no window, busy) is no fault of the chat: it is not put to wait', { skip: !python }, () => {
  const out = run(`
state = {}
count = vo._read_chat(lambda *a: (201, None), state, '+48600100201', '+48600100201', lambda *a: None, name='Анна', run=lambda who: (2, '', 'Viber window not found'))
print(json.dumps({'count': count, 'failed': state.get('out_failed'), 'read': state.get('out_read')}))`, {});
  assert.equal(out.count, null);
  assert.equal(out.failed, null);
  assert.equal(out.read, null);
});
