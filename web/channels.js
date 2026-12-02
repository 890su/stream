// How a channel looks in the conversation list (owner, 2026-12-02): a coloured round icon with the channel's mark —
// Telegram, WhatsApp, Viber, a phone (calls and SMS of one number share one icon colour), a note for my own — and, to the
// right of it, a short caption: «BY» or «PL» for the accounts. Caption, colour and an own icon can be set per channel in
// «Настройки» (channelsettings.js, saved on the server: `channel_looks`); an empty caption is a choice. `channelInfo`,
// `lookOf` are pure (tested in node); `channelIcon` builds the DOM.

// The marks drawn white on the coloured circle (24-px grid). Telegram's is the usual paper plane; the others are plain
// drawings of the same idea: a speech bubble with a handset.
const HANDSET = '<path fill="#fff" stroke="none" d="M9.6 8.9c.2-.4.6-.4.8 0l.6 1.2c.1.2.1.4-.1.6l-.4.4c.4.9 1.1 1.5 2 2l.4-.4c.2-.2.4-.2.6-.1l1.2.6c.4.2.4.6 0 .8-.5.6-1.3.8-2.1.5-1.9-.6-3.2-1.9-3.8-3.7-.2-.8 0-1.4.6-1.9Z"/>';
const GLYPHS = {
  telegram: '<path fill="#fff" stroke="none" transform="translate(4.4 4.6) scale(.63)" d="M9.78 18.65 10.06 14.42 17.74 7.5C18.08 7.19 17.67 7.04 17.22 7.31L7.74 13.3 3.64 12C2.76 11.75 2.75 11.14 3.84 10.7L19.81 4.54C20.54 4.21 21.24 4.72 20.96 5.84L18.24 18.65C18.05 19.56 17.5 19.78 16.74 19.36L12.6 16.3 10.61 18.23C10.38 18.46 10.19 18.65 9.78 18.65Z"/>',
  whatsapp: `<path d="M12 5.2a6.8 6.8 0 0 0-5.8 10.3l-.9 3.3 3.4-.9A6.8 6.8 0 1 0 12 5.2Z"/>${HANDSET}`,
  viber: `<path d="M8 5.6h8a2.4 2.4 0 0 1 2.4 2.4v5a2.4 2.4 0 0 1-2.4 2.4h-3.4L9 18.2v-2.8H8A2.4 2.4 0 0 1 5.6 13V8A2.4 2.4 0 0 1 8 5.6Z"/>${HANDSET}<path d="M13.2 7.8a2.4 2.4 0 0 1 1.6 1.6"/>`,
  call: '<path transform="translate(4.6 4.6) scale(.62)" d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2 2A16 16 0 0 1 4.5 5.5a2 2 0 0 1 2-2Z"/>',
  sms: '<path transform="translate(4.6 4.8) scale(.62)" d="M20 14a3 3 0 0 1-3 3h-6l-5 3v-3a3 3 0 0 1-2-3V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3z"/>',
  note: '<path transform="translate(4.8 4.8) scale(.6)" d="M5 4h10l4 4v12H5Z M15 4v4h4M8.5 12h7M8.5 15.5h5"/>',
};

// The channels the settings list: key, title, drawing, default colour and default caption.
export const CHANNELS = [
  { key: 'telegram_by', title: 'Telegram BY', glyph: 'telegram', color: '#229ed9', label: 'BY' },
  { key: 'telegram_pl', title: 'Telegram PL', glyph: 'telegram', color: '#229ed9', label: 'PL' },
  { key: 'whatsapp_pl', title: 'WhatsApp PL', glyph: 'whatsapp', color: '#25d366', label: 'PL' },
  { key: 'viber', title: 'Viber', glyph: 'viber', color: '#7360f2', label: '' },
  { key: 'phone', title: 'Телефон и SMS', glyph: 'call', color: '#f59e0b', label: '' },
  { key: 'me', title: 'Мои записи', glyph: 'note', color: '#8a8f98', label: '' },
];
const FAMILY_COLOR = { telegram: '#229ed9', whatsapp: '#25d366' };

// { key, glyph } of the channel a message came through. A phone number's calls and SMS are one key, `phone`.
export function channelInfo(event) {
  const data = event?.payload?.data ?? {};
  if (data.telegram) return { key: `telegram_${data.telegram.account}`, glyph: 'telegram' };
  if (data.whatsapp) return { key: `whatsapp_${data.whatsapp.account}`, glyph: 'whatsapp' };
  if (data.viber) return { key: 'viber', glyph: 'viber' };
  const connector = data.outbound?.connector ?? '';
  if (connector.startsWith('telegram_')) return { key: connector, glyph: 'telegram' };
  if (connector.startsWith('whatsapp_')) return { key: connector, glyph: 'whatsapp' };
  if (connector === 'viber') return { key: 'viber', glyph: 'viber' };
  if (event?.kind === 'sms') return { key: 'phone', glyph: 'sms' };
  if (event?.kind === 'call') return { key: 'phone', glyph: 'call' };
  return { key: 'me', glyph: 'note' };
}

// What to draw for a channel: the owner's settings over the defaults. An empty caption of the owner stays empty; an
// account the list does not know (a new Telegram account) gets its code as the caption.
export function lookOf(info, looks = {}) {
  const known = CHANNELS.find((item) => item.key === info.key);
  const [family, account = ''] = info.key.split('_');
  const own = looks?.[info.key] ?? {};
  return {
    key: info.key,
    glyph: info.glyph,
    color: own.color ?? known?.color ?? FAMILY_COLOR[family] ?? '#8a8f98',
    label: own.label ?? known?.label ?? (account ? account.toUpperCase() : ''),
    image: own.icon ?? null,
  };
}

const SVG = 'http://www.w3.org/2000/svg';

// The icon alone: a coloured circle with the white mark, or the owner's own image.
export function channelIcon(look, size = 22) {
  if (look.image) {
    const image = document.createElement('img');
    image.className = 'chan-icon chan-image';
    image.src = look.image;
    image.alt = '';
    image.width = size; image.height = size;
    return image;
  }
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size)); svg.setAttribute('height', String(size));
  svg.setAttribute('class', 'chan-icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `<circle cx="12" cy="12" r="12" fill="${look.color}" stroke="none"/><g fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[look.glyph] ?? GLYPHS.note}</g>`;
  return svg;
}

// The icon with its caption to the right: <span class="chan"> icon [label] </span>.
export function channelBadge(info, looks, size = 22) {
  const look = lookOf(info, looks);
  const node = document.createElement('span');
  node.className = 'chan';
  node.append(channelIcon(look, size));
  if (look.label) {
    const label = document.createElement('span');
    label.className = 'chan-label';
    label.textContent = look.label;
    node.append(label);
  }
  return node;
}
