// One-time codes from SMS on top of Stream (owner 2026-12-31; src/phonecodes.ts): «Profil Zaufany · 48291375 · 2 мин» with a copy
// button, the SMS text on a tap, × hides it. The server keeps a code 15 minutes in memory and signals «codes»; this asks
// /api/codes then and on every connect, and drops a code by itself when its 15 minutes are over. Nothing is stored on the device.
import { element, button } from './dom.js';

export const TTL_MS = 15 * 60_000;

// What a row shows: the alive codes, newest first, with minutes since. Pure.
export function codeRows(codes, now, hidden = new Set()) {
  return (codes ?? [])
    .filter((item) => !hidden.has(item.id) && Date.parse(item.at) + TTL_MS > now)
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((item) => ({ ...item, ago: ago(now - Date.parse(item.at)) }));
}

const ago = (ms) => (ms < 60_000 ? 'сейчас' : `${Math.floor(ms / 60_000)} мин`);
// What goes to the clipboard: the digits only («482 913» → 482913).
export const copyText = (code) => String(code).replace(/[\s-]/g, '');

export function setupSmsCodes({ getToken, root = document.body, now = Date.now, fetchImpl = (...args) => fetch(...args), clipboard = () => navigator.clipboard }) {
  const box = element('aside', 'sms-codes');
  box.setAttribute('aria-label', 'Коды из SMS');
  box.setAttribute('aria-live', 'polite');
  box.hidden = true;
  root.append(box);
  let codes = [];
  const hidden = new Set();
  const open = new Set();
  let timer;

  function render() {
    const rows = codeRows(codes, now(), hidden);
    box.replaceChildren(...rows.map(row));
    box.hidden = !rows.length;
    clearTimeout(timer);
    if (rows.length) timer = setTimeout(render, 30_000);
  }

  function row(item) {
    const line = element('div', 'sms-code');
    const from = button('sms-code-from', item.from, () => { if (open.has(item.id)) open.delete(item.id); else open.add(item.id); render(); }, 'Показать текст SMS');
    const code = button('sms-code-value', item.code, async () => {
      try { await clipboard().writeText(copyText(item.code)); code.textContent = 'Скопировано'; setTimeout(() => { code.textContent = item.code; }, 1500); }
      catch { code.textContent = item.code; }
    }, `Скопировать код ${item.code}`);
    const close = button('sms-code-close', '×', () => { hidden.add(item.id); render(); }, 'Скрыть код');
    line.append(from, code, element('span', 'sms-code-ago', item.ago), close);
    if (open.has(item.id)) line.append(element('p', 'sms-code-text', item.text));
    return line;
  }

  async function refresh() {
    const token = await getToken();
    if (!token) return;
    try {
      const response = await fetchImpl('/api/codes', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      if (!response.ok) return;
      codes = (await response.json()).codes ?? [];
      render();
    } catch { /* offline: the next connect asks again */ }
  }

  return { refresh, render };
}
