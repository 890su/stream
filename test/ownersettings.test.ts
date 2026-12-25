import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OwnerSettings } from '../src/ownersettings.ts';
import { fixture } from './helpers.ts';

// How the AI makes new tasks (design 2026-11-21): unconfirmed until the owner's ✓, or real at once.
test('new AI tasks wait unconfirmed by default; the choice is kept in the data folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'settings-'));
  try {
    const settings = new OwnerSettings(join(dir, 'settings.json'));
    assert.equal(settings.triageNewTasks(), 'unconfirmed');
    settings.setTriageNewTasks('confirmed');
    assert.equal(new OwnerSettings(join(dir, 'settings.json')).triageNewTasks(), 'confirmed');
    assert.throws(() => settings.setTriageNewTasks('maybe' as never), /unconfirmed или confirmed/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the System screen sets the mode; a bad value or no owner token is refused', async () => {
  const f = await fixture({ secrets: true });
  try {
    const set = (body: unknown, auth = true) => (auth ? f.request : (path: string, init: RequestInit) => fetch(f.base + path, init))('/api/settings/triage-new-tasks',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await set({ value: 'confirmed' })).status, 200);
    assert.equal(new OwnerSettings(join(f.directory, 'settings.json')).triageNewTasks(), 'confirmed');
    const bad = await set({ value: 'x' });
    assert.equal(bad.status, 400);
    assert.match(((await bad.json()) as { error: string }).error, /unconfirmed или confirmed/);
    assert.equal((await set({ value: 'unconfirmed' }, false)).status, 401);
  } finally { await f.stop(); }
});

test('read conversations go to the archive after 3 quiet days unless the owner saved another term', () => {
  const dir = mkdtempSync(join(tmpdir(), 'settings-'));
  try {
    const settings = new OwnerSettings(join(dir, 'settings.json'));
    assert.equal(settings.archiveReadDays(), 3);
    settings.setArchiveReadDays(5);
    assert.equal(new OwnerSettings(join(dir, 'settings.json')).archiveReadDays(), 5);
    assert.equal(settings.triageNewTasks(), 'unconfirmed', 'saving the term keeps the other settings');
    assert.throws(() => settings.setArchiveReadDays(31), /от 0 до 30/);
    assert.throws(() => settings.setArchiveReadDays(1.5), /от 0 до 30/);
    assert.equal(new OwnerSettings(join(dir, 'settings.json')).archiveReadDays(), 5, 'a refused value is not saved');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// How channels look in the conversation list (2026-12-02): caption (may be empty), colour, own icon; kept in the data
// folder and sent with the capture config. Colours and texts are made up.
test('channel looks are checked, kept and sent with the config; a bad one is refused', async () => {
  const f = await fixture({ secrets: true });
  try {
    const post = (value: unknown) => f.request('/api/settings/channel-looks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value }) });
    const icon = 'data:image/png;base64,iVBORw0KGgo=';
    const looks = { telegram_by: { label: '', color: '#229ED9' }, viber: { color: '#7360f2', icon }, phone: { label: 'Т' } };
    assert.equal((await post(looks)).status, 200);
    const kept = new OwnerSettings(join(f.directory, 'settings.json')).channelLooks();
    assert.deepEqual(kept, { telegram_by: { label: '', color: '#229ed9' }, viber: { color: '#7360f2', icon }, phone: { label: 'Т' } });
    const config = await (await fetch(`${f.base}/capture-config.json`)).json() as { channel_looks: unknown };
    assert.deepEqual(config.channel_looks, kept);
    for (const bad of [{ viber: { color: 'red' } }, { viber: { label: 'слишком длинная' } }, { viber: { icon: 'http://x/y.png' } }, { 'Bad Key': {} }, []]) {
      assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
    }
    assert.equal((await post({})).status, 200); // nothing set: the defaults
    assert.deepEqual(new OwnerSettings(join(f.directory, 'settings.json')).channelLooks(), {});
  } finally { await f.stop(); }
});

test('people answer clients through no channel until the owner switches it on, with a signature or not', () => {
  const dir = mkdtempSync(join(tmpdir(), 'settings-'));
  try {
    const settings = new OwnerSettings(join(dir, 'settings.json'));
    assert.deepEqual(settings.peopleReply(), {});
    settings.setPeopleReply({ viber: { reply: true, sign: true }, telegram_by: { reply: false, sign: false } });
    assert.deepEqual(new OwnerSettings(join(dir, 'settings.json')).peopleReply(), { viber: { reply: true, sign: true }, telegram_by: { reply: false, sign: false } });
    assert.throws(() => settings.setPeopleReply({ 'Bad Key': { reply: true, sign: false } }), /канал/);
    assert.throws(() => settings.setPeopleReply({ viber: { reply: 'yes' } }), /reply/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
