// «Настройки» → «Каналы» (owner, 2026-12-02): how each channel looks in the conversation list — the caption to the right of
// the icon (may be left empty), the icon's colour, or an own icon (a picture, shrunk to 64 px here). Saved on the server
// as a whole (`/api/settings/channel-looks`, same on every device) and drawn at once. Defaults — channels.js.
import { getSetting } from './db.js';
import { CHANNELS, accountInfo, lookOf, channelBadge, setChannelLooks } from './channels.js';
import { element } from './dom.js';

const SIZE = 64;

// A picture file as a small PNG data URL, contained in a 64-px square.
export async function smallIcon(file) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE; canvas.height = SIZE;
  const scale = Math.min(SIZE / bitmap.width, SIZE / bitmap.height);
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, (SIZE - width) / 2, (SIZE - height) / 2, width, height);
  bitmap.close?.();
  return canvas.toDataURL('image/png');
}

// One editor per channel, embedded into its connection card. All editors share a single serialized save queue.
export function setupChannelSettings({ config, notify, onChange }) {
  const current = () => config.channel_looks ?? {};

  async function save(next) {
    const response = await fetch('/api/settings/channel-looks', { method: 'POST', body: JSON.stringify({ value: next }),
      headers: { Authorization: `Bearer ${await getSetting('ownerToken')}`, 'Content-Type': 'application/json' } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error ?? 'Не удалось сохранить');
    config.channel_looks = next;
    setChannelLooks(next);
    await onChange();
  }
  // Changes one channel's look (`change` merged in; a key set to undefined is dropped; an empty look is removed).
  // Changes are applied one after another, so two quick edits never overwrite each other.
  let queue = Promise.resolve();
  function change(key, patch) {
    queue = queue.then(async () => {
      const own = { ...(current()[key] ?? {}), ...patch };
      for (const field of Object.keys(own)) if (own[field] === undefined) delete own[field];
      const next = { ...current() };
      if (Object.keys(own).length) next[key] = own; else delete next[key];
      try { await save(next); } catch (error) { notify(error.message); }
    });
    return queue;
  }

  function row(key, { titled = false } = {}) {
    const channel = CHANNELS.find(item => item.key === key) ?? { ...accountInfo(key), title: key };
    const look = lookOf({ key: channel.key, glyph: channel.glyph }, current());
    const item = element('div', 'channel-look');
    item.dataset.channel = channel.key;
    const name = element('span', 'channel-look-name');
    name.append(channelBadge(channel, current(), 28), element('span', 'channel-look-title', titled ? channel.title : 'Внешний вид'));
    const draw = () => { if (item.isConnected) item.replaceWith(row(key, { titled })); };
    const update = (patch) => change(channel.key, patch).finally(draw);

    const label = element('input', 'channel-look-label');
    label.type = 'text';
    label.maxLength = 6;
    label.value = look.label;
    label.placeholder = 'подпись';
    label.setAttribute('aria-label', `Подпись справа от значка: ${channel.title} (можно оставить пустой)`);
    label.onkeydown = (event) => { if (event.key === 'Enter') { event.preventDefault(); label.blur(); } };
    label.onchange = () => update({ label: label.value.trim() });

    const color = element('input', 'channel-look-color');
    color.type = 'color';
    color.value = look.color;
    color.setAttribute('aria-label', `Цвет значка: ${channel.title}`);
    color.onchange = () => update({ color: color.value });

    const file = element('input');
    file.type = 'file';
    file.accept = 'image/png,image/jpeg,image/webp';
    file.hidden = true;
    file.onchange = async () => {
      const picked = file.files?.[0];
      if (!picked) return;
      try { await update({ icon: await smallIcon(picked) }); } catch { notify('Не удалось прочитать картинку'); }
    };
    const own = element('button', 'link-button', look.image ? 'Другой значок…' : 'Свой значок…');
    own.type = 'button';
    own.onclick = () => file.click();
    const actions = [own];
    if (look.image) {
      const standard = element('button', 'link-button', 'Стандартный');
      standard.type = 'button';
      standard.onclick = () => update({ icon: undefined });
      actions.push(standard);
    }
    if (current()[channel.key]) {
      const reset = element('button', 'link-button', 'Сбросить');
      reset.type = 'button';
      reset.onclick = () => update({ label: undefined, color: undefined, icon: undefined });
      actions.push(reset);
    }
    item.append(name, label, color, ...actions, file);
    return item;
  }

  return { row };
}
