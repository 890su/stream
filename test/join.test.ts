import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { codeFromHash, installWay, showCode } from '../web/join.js';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { inviteText, personLine } from '../web/peoplebox.js';

// The entrance of the tasks app and the owner's list of its people (CONCEPT.md §2.16). Made-up people.
test('the code of a link is read only after #join=', () => {
  assert.equal(codeFromHash('#join=abcdefghij_klmnopqrst-123456789a'), 'abcdefghij_klmnopqrst-123456789a');
  for (const hash of ['', '#', '#join=', '#join=short', '#join=<script>alert(1)</script>', '#other=abcdefghijklmnopqrstuvwxyz']) assert.equal(codeFromHash(hash), null);
  assert.equal(showCode('ABCD2345'), 'ABCD-2345');
});

test('an iPhone installs by hand and enters apart from its browser; elsewhere the browser asks', () => {
  assert.equal(installWay({ standalone: true, prompt: {}, agent: 'iPhone' }), 'done');
  assert.equal(installWay({ standalone: false, prompt: {}, agent: 'Android' }), 'prompt');
  assert.equal(installWay({ standalone: false, prompt: null, agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0)' }), 'ios');
  assert.equal(installWay({ standalone: false, prompt: null, agent: 'Macintosh', touch: 5 }), 'ios', 'an iPad says it is a Mac');
  assert.equal(installWay({ standalone: false, prompt: null, agent: 'Macintosh', touch: 0 }), 'menu');
});

test('the owner sees who uses the app and from what', () => {
  assert.equal(personLine({ state: 'invited', devices: [], bytes: 0 }), 'приглашён, ещё не вошёл');
  const line = personLine({ state: 'active', bytes: 12_582_912, devices: [{ title: 'Windows · Chrome', seen_at: '2026-12-13T10:00:00Z' }, { title: 'Android · Chrome', seen_at: '2026-12-14T10:00:00Z' }] });
  assert.match(line, /^пользуется · Android · Chrome, 14 дек.* · файлы 12 МБ$/);
  assert.match(inviteText({ link: 'https://tasks.example/#join=x' }), /3 дня.*один раз:\nhttps:\/\/tasks\.example/);
});
