import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync } from 'node:fs';
import { fixture } from './helpers.ts';
import { VERSIONED, buildId } from '../src/server/static.ts';

const list = (source: string, name: string) =>
  JSON.parse(new RegExp(`const ${name} = (\\[[^\\n]+\\]);`).exec(source)![1]!.replaceAll("'", '"')) as string[];

test('every offline shell asset and manifest entry is served with the expected content', async () => {
  const f = await fixture();
  try {
    const worker = await (await fetch(f.base + '/sw.js')).text();
    const build = await buildId();
    assert.doesNotMatch(worker, /__BUILD__/);
    assert.match(worker, new RegExp(`const BUILD = '${build}'`));
    assert.deepEqual(list(worker, 'VERSIONED'), VERSIONED);
    for (const asset of ['/', ...list(worker, 'STATIC'), ...VERSIONED.map((file) => `/v/${build}/${file}`)]) {
      const response = await fetch(f.base + asset);
      assert.equal(response.status, 200, asset);
      assert.ok((await response.arrayBuffer()).byteLength, asset);
    }
    const manifest = await (await fetch(f.base + '/manifest.json')).json();
    assert.equal(manifest.display, 'standalone');
    assert.deepEqual(manifest.shortcuts.map((item: { url: string }) => item.url), ['/?add=1', '/?list=today', '/?mode=voice', '/?mode=photo', '/?mode=text']);
    assert.equal(manifest.share_target.method, 'POST');
    assert.equal(manifest.share_target.action, '/share-target');
    for (const size of [192, 512]) {
      const bytes = Buffer.from(await (await fetch(`${f.base}/icon-${size}.png`)).arrayBuffer());
      assert.equal(bytes.readUInt32BE(16), size);
      assert.equal(bytes.readUInt32BE(20), size);
    }
    const config = await (await fetch(f.base + '/capture-config.json')).json();
    assert.ok(config.retry_initial_ms < config.retry_max_ms);
    assert.ok(config.request_timeout_ms > 0);
  } finally { await f.stop(); }
});

test('every client file is versioned, so caches can never mix two builds', () => {
  const files = readdirSync(new URL('../web/', import.meta.url)).filter((file) => /\.(js|css)$/.test(file) && file !== 'sw.js');
  assert.deepEqual([...files].sort(), [...VERSIONED].sort());
});

test('settings and connection controls use one dialog, with no nested token and mailbox forms', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  const settings = /<dialog id="settings"[\s\S]*?<\/dialog>/.exec(html)?.[0] ?? '';
  assert.match(settings, /<\/form>\s*<section id="system-body"/);
  assert.match(settings, /id="system-refresh"/);
  assert.doesNotMatch(html, /<dialog id="system"|id="channel-looks"/);
});

test('the conversation modules ship and the feed of cases is gone (P14)', async () => {
  const { readFileSync } = await import('node:fs');
  const worker = list(readFileSync(new URL('../web/sw.js', import.meta.url), 'utf8'), 'VERSIONED');
  for (const files of [VERSIONED, worker]) {
    for (const file of ['conversations.js', 'convlist.js', 'filters.js', 'parties.js']) assert.ok(files.includes(file), file);
    for (const file of ['cases.js', 'caserow.js']) assert.ok(!files.includes(file), file);
  }
});

test('page and worker are always revalidated; versioned files are immutable; old builds are gone', async () => {
  const f = await fixture();
  try {
    const build = await buildId();
    const page = await fetch(f.base + '/');
    assert.equal(page.headers.get('cache-control'), 'no-cache');
    const html = await page.text();
    assert.match(html, new RegExp(`/v/${build}/app\\.js`));
    assert.match(html, new RegExp(`/v/${build}/styles\\.css`));
    assert.equal((await fetch(f.base + '/sw.js')).headers.get('cache-control'), 'no-cache');
    const asset = await fetch(`${f.base}/v/${build}/app.js`);
    assert.match(asset.headers.get('cache-control')!, /immutable/);
    for (const gone of ['/v/000000000000/app.js', `/v/${build}/unknown.js`, '/app.js', '/styles.css']) {
      assert.equal((await fetch(f.base + gone)).status, 404, gone);
    }
  } finally { await f.stop(); }
});

test('every client module parses, so a typo cannot ship a blank screen', async () => {
  const { execFileSync } = await import('node:child_process');
  const { readdirSync: list } = await import('node:fs');
  for (const file of list(new URL('../web/', import.meta.url)).filter((name) => name.endsWith('.js'))) {
    execFileSync(process.execPath, ['--check', new URL(`../web/${file}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')], { stdio: 'pipe' });
  }
});

test('capture config carries the pulse thresholds and weights (registry/pulse.json)', async () => {
  const f = await fixture();
  try {
    const config = await (await fetch(f.base + '/capture-config.json')).json();
    assert.equal(config.pulse.hot_wait_hours, 2);
    assert.equal(config.pulse.weights.hot, 1000);
    assert.deepEqual(config.pulse.money_templates, ['lead', 'money']);
  } finally { await f.stop(); }
});

test('an open conversation\'s bar has «⏱ Отложить» and «В архив», «В конец очереди» under ⋮ (the queue, CONCEPT.md §5)', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  for (const [id, label] of [['chat-snooze', 'Отложить'], ['chat-archive', 'В архив']]) {
    assert.match(html, new RegExp(`<button id="${id}" type="button"[^>]*aria-label="${label}"`), id);
  }
  // «↧ В конец очереди» moved under ⋮ (review 2026-12-01: one row on top).
  assert.match(html, /<div id="chat-details"[^>]*>\s*<button id="chat-requeue" type="button"[^>]*>В конец очереди</);
});
