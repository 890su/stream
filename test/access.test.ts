import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AccessStore, deviceTitle } from '../src/people/access.ts';

// Who may enter the tasks app (CONCEPT.md §2.16). Made-up people.
const CONTACT = '6d0d0b1e-0000-4000-8000-000000000001';
function store(run: (access: AccessStore, clock: { at: number }, dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'access-'));
  const clock = { at: Date.parse('2026-12-14T10:00:00Z') };
  const access = new AccessStore(join(dir, 'access.db'), () => clock.at);
  try { run(access, clock, dir); } finally { access.close(); rmSync(dir, { recursive: true, force: true }); }
}
const from = (address = '10.0.0.1') => ({ address, agent: 'Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile Safari/537.36' });
const status = (code: number) => (error: { status?: number }) => error.status === code;

test('a link lets one device in, once; its token opens the person', () => store((access) => {
  const { person, code } = access.invite({ name: ' Анна  Тест ', contact: CONTACT });
  assert.deepEqual([person.name, person.state], ['Анна Тест', 'invited']);
  const entered = access.join(code, from());
  assert.equal(entered.person.state, 'active');
  assert.equal(access.auth(`Bearer ${entered.token}`)!.person.id, person.id);
  assert.equal(access.auth('Bearer ' + 'x'.repeat(43)), null);
  assert.equal(access.auth(undefined), null);
  assert.throws(() => access.join(code, from()), (error: Error & { status: number }) => error.status === 410 && /уже использована/.test(error.message));
  assert.equal(access.list()[0]!.devices[0]!.title, 'Android · Chrome');
}));

test('a link lives three days; a new one puts out the previous; one contact is one person', () => store((access, clock) => {
  const first = access.invite({ name: 'Анна', contact: CONTACT });
  const second = access.invite({ name: 'Анна', contact: CONTACT });
  assert.equal(first.person.id, second.person.id);
  assert.throws(() => access.join(first.code, from()), status(403));
  clock.at += 3 * 86_400_000 + 1;
  assert.throws(() => access.join(second.code, from()), (error: Error) => /Срок ссылки вышел/.test(error.message));
}));

test('another device comes in by a short code, typed as people type', () => store((access, clock) => {
  const { person, code } = access.invite({ name: 'Анна' });
  access.join(code, from());
  const device = access.deviceCode(person.id);
  assert.match(device.code, /^[2-9A-HJKMNP-Z]{8}$/);
  access.join(` ${device.code.slice(0, 4).toLowerCase()}-${device.code.slice(4)} `, from());
  assert.equal(access.devices(person.id).length, 2);
  const late = access.deviceCode(person.id);
  clock.at += 10 * 60_000 + 1;
  assert.throws(() => access.join(late.code, from()), (error: Error) => /Срок кода вышел/.test(error.message));
}));

test('guessing stops after five wrong codes from an address, and lets go later', () => store((access, clock) => {
  const { code } = access.invite({ name: 'Анна' });
  for (let i = 0; i < 5; i += 1) assert.throws(() => access.join(`WRONG${i}`, from('10.0.0.9')), status(403));
  assert.throws(() => access.join(code, from('10.0.0.9')), status(429));
  access.join(code, from('10.0.0.2')); // another address is not punished
  clock.at += 10 * 60_000 + 1;
  assert.throws(() => access.join('WRONG', from('10.0.0.9')), status(403));
}));

test('a closed person keeps the space and gets in again when opened; a dropped device does not', () => store((access) => {
  const { person, code } = access.invite({ name: 'Анна' });
  const { token } = access.join(code, from());
  access.setState(person.id, 'closed');
  assert.equal(access.auth(`Bearer ${token}`)!.person.state, 'closed');
  assert.throws(() => access.link(person.id), status(409));
  access.setState(person.id, 'active');
  assert.equal(access.auth(`Bearer ${token}`)!.person.state, 'active');
  access.dropDevice(person.id, access.devices(person.id)[0]!.id);
  assert.equal(access.auth(`Bearer ${token}`), null);
  assert.throws(() => access.setState(person.id, 'owner'), status(400));
  access.remove(person.id);
  assert.deepEqual(access.list(), []);
}));

test('the file holds no link, code or token as it is', () => store((access, _clock, dir) => {
  const { person, code } = access.invite({ name: 'Анна' });
  const { token } = access.join(code, from());
  const device = access.deviceCode(person.id).code;
  const bytes = readdirSync(dir).map((file) => readFileSync(join(dir, file), 'latin1')).join('');
  for (const secret of [code, token, device]) assert.ok(!bytes.includes(secret));
}));

test('the owner\'s features of a person: only the ones the app has, gone with the person', () => store((access) => {
  const { person } = access.invite({ name: 'Анна', contact: CONTACT });
  assert.equal(access.featuresOf(person.id), null);
  assert.deepEqual(access.setFeatures(person.id, ['calendar']), ['calendar']);
  assert.deepEqual(access.featuresOf(person.id), ['calendar']);
  assert.throws(() => access.setFeatures(person.id, ['own']), /Нет такой возможности/);
  assert.equal(access.setFeatures(person.id, null), null);
  assert.equal(access.featuresOf(person.id), null);
  access.setFeatures(person.id, ['focus']);
  access.remove(person.id);
  assert.throws(() => access.featuresOf(person.id));
}));

test('a device is named by its system and browser', () => {
  assert.equal(deviceTitle('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Mobile Safari/604.1'), 'iPhone · Safari');
  assert.equal(deviceTitle(''), 'Устройство');
});
