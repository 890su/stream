// How a channel looks in the conversation list (owner, 2026-12-02): a coloured round icon with the channel's mark —
// Telegram, WhatsApp, Viber, a phone (calls and SMS of one number share one icon colour), a note for my own — and, to the
// right of it, an optional configured caption. Account identity stays as a small corner index. Caption, colour and an own icon can be set per channel in
// «Настройки» (channelsettings.js, saved on the server: `channel_looks`); an empty caption is a choice. `channelInfo`,
// `lookOf` are pure (tested in node); `channelIcon` builds the DOM.

// The marks drawn white on the coloured circle (24-px grid). Telegram's is the usual paper plane, Viber's the usual
// bubble with a handset (Simple Icons, CC0); WhatsApp's is my own approximate drawing.
const HANDSET = '<path fill="#fff" stroke="none" d="M9.6 8.9c.2-.4.6-.4.8 0l.6 1.2c.1.2.1.4-.1.6l-.4.4c.4.9 1.1 1.5 2 2l.4-.4c.2-.2.4-.2.6-.1l1.2.6c.4.2.4.6 0 .8-.5.6-1.3.8-2.1.5-1.9-.6-3.2-1.9-3.8-3.7-.2-.8 0-1.4.6-1.9Z"/>';
const GLYPHS = {
  telegram: '<path fill="#fff" stroke="none" transform="translate(4.4 4.6) scale(.63)" d="M9.78 18.65 10.06 14.42 17.74 7.5C18.08 7.19 17.67 7.04 17.22 7.31L7.74 13.3 3.64 12C2.76 11.75 2.75 11.14 3.84 10.7L19.81 4.54C20.54 4.21 21.24 4.72 20.96 5.84L18.24 18.65C18.05 19.56 17.5 19.78 16.74 19.36L12.6 16.3 10.61 18.23C10.38 18.46 10.19 18.65 9.78 18.65Z"/>',
  whatsapp: `<path d="M12 5.2a6.8 6.8 0 0 0-5.8 10.3l-.9 3.3 3.4-.9A6.8 6.8 0 1 0 12 5.2Z"/>${HANDSET}`,
  viber: '<path fill="#fff" stroke="none" transform="translate(4.2 4.2) scale(.65)" d="M11.4 0C9.473.028 5.333.344 3.02 2.467 1.302 4.187.696 6.7.633 9.817.57 12.933.488 18.776 6.12 20.36h.003l-.004 2.416s-.037.977.61 1.177c.777.242 1.234-.5 1.98-1.302.407-.44.972-1.084 1.397-1.58 3.85.326 6.812-.416 7.15-.525.776-.252 5.176-.816 5.892-6.657.74-6.02-.36-9.83-2.34-11.546-.596-.55-3.006-2.3-8.375-2.323 0 0-.395-.025-1.037-.017zm.058 1.693c.545-.004.88.017.88.017 4.542.02 6.717 1.388 7.222 1.846 1.675 1.435 2.53 4.868 1.906 9.897v.002c-.604 4.878-4.174 5.184-4.832 5.395-.28.09-2.882.737-6.153.524 0 0-2.436 2.94-3.197 3.704-.12.12-.26.167-.352.144-.13-.033-.166-.188-.165-.414l.02-4.018c-4.762-1.32-4.485-6.292-4.43-8.895.054-2.604.543-4.738 1.996-6.173 1.96-1.773 5.474-2.018 7.11-2.03zm.38 2.602c-.167 0-.303.135-.304.302 0 .167.133.303.3.305 1.624.01 2.946.537 4.028 1.592 1.073 1.046 1.62 2.468 1.633 4.334.002.167.14.3.307.3.166-.002.3-.138.3-.304-.014-1.984-.618-3.596-1.816-4.764-1.19-1.16-2.692-1.753-4.447-1.765zm-3.96.695c-.19-.032-.4.005-.616.117l-.01.002c-.43.247-.816.562-1.146.932-.002.004-.006.004-.008.008-.267.323-.42.638-.46.948-.008.046-.01.093-.007.14 0 .136.022.27.065.4l.013.01c.135.48.473 1.276 1.205 2.604.42.768.903 1.5 1.446 2.186.27.344.56.673.87.984l.132.132c.31.308.64.6.984.87.686.543 1.418 1.027 2.186 1.447 1.328.733 2.126 1.07 2.604 1.206l.01.014c.13.042.265.064.402.063.046.002.092 0 .138-.008.31-.036.627-.19.948-.46.004 0 .003-.002.008-.005.37-.33.683-.72.93-1.148l.003-.01c.225-.432.15-.842-.18-1.12-.004 0-.698-.58-1.037-.83-.36-.255-.73-.492-1.113-.71-.51-.285-1.032-.106-1.248.174l-.447.564c-.23.283-.657.246-.657.246-3.12-.796-3.955-3.955-3.955-3.955s-.037-.426.248-.656l.563-.448c.277-.215.456-.737.17-1.248-.217-.383-.454-.756-.71-1.115-.25-.34-.826-1.033-.83-1.035-.137-.165-.31-.265-.502-.297zm4.49.88c-.158.002-.29.124-.3.282-.01.167.115.312.282.324 1.16.085 2.017.466 2.645 1.15.63.688.93 1.524.906 2.57-.002.168.13.306.3.31.166.003.305-.13.31-.297.025-1.175-.334-2.193-1.067-2.994-.74-.81-1.777-1.253-3.05-1.346h-.024zm.463 1.63c-.16.002-.29.127-.3.287-.008.167.12.31.288.32.523.028.875.175 1.113.422.24.245.388.62.416 1.164.01.167.15.295.318.287.167-.008.295-.15.287-.317-.03-.644-.215-1.178-.58-1.557-.367-.378-.893-.574-1.52-.607h-.018z"/>',
  call: '<path transform="translate(4.6 4.6) scale(.62)" d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2 2A16 16 0 0 1 4.5 5.5a2 2 0 0 1 2-2Z"/>',
  sms: '<path transform="translate(4.6 4.8) scale(.62)" d="M20 14a3 3 0 0 1-3 3h-6l-5 3v-3a3 3 0 0 1-2-3V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3z"/>',
  mail: '<path transform="translate(4.6 4.6) scale(.62)" d="M3.5 6h17v12h-17Z M3.5 6.5 12 13l8.5-6.5"/>',
  tasks: '<path transform="translate(4.8 4.8) scale(.6)" d="M5 5h14v14H5Z M8.5 12l2.5 2.5 4.5-5"/>',
  note: '<path transform="translate(4.8 4.8) scale(.6)" d="M5 4h10l4 4v12H5Z M15 4v4h4M8.5 12h7M8.5 15.5h5"/>',
};

// The channels the settings list: key, title, drawing, default colour and default caption.
export const CHANNELS = [
  { key: 'telegram_by', title: 'Telegram BY', glyph: 'telegram', color: '#229ed9', label: '' },
  { key: 'telegram_pl', title: 'Telegram PL', glyph: 'telegram', color: '#229ed9', label: '' },
  { key: 'whatsapp_pl', title: 'WhatsApp PL', glyph: 'whatsapp', color: '#25d366', label: '' },
  { key: 'viber', title: 'Viber', glyph: 'viber', color: '#7360f2', label: '' },
  { key: 'phone', title: 'Телефон и SMS', glyph: 'call', color: '#f59e0b', label: '' },
  { key: 'email', title: 'Почта', glyph: 'mail', color: '#d9534f', label: '' },
  { key: 'tasks', title: 'Задачи (приложение)', glyph: 'tasks', color: '#4f7fd9', label: '' },
  { key: 'me', title: 'Заметки', glyph: 'note', color: '#8a8f98', label: '' },
];
const FAMILY_COLOR = { telegram: '#229ed9', whatsapp: '#25d366' };

// { key, glyph } of the channel a message came through. A phone number's calls and SMS are one key, `phone`.
export function channelInfo(event) {
  const data = event?.payload?.data ?? {};
  if (data.telegram) return { key: `telegram_${data.telegram.account}`, glyph: 'telegram' };
  if (data.whatsapp) return { key: `whatsapp_${data.whatsapp.account}`, glyph: 'whatsapp' };
  if (data.viber) return { key: 'viber', glyph: 'viber' };
  if (data.email) return { key: 'email', glyph: 'mail' }; // every mailbox one channel (CONCEPT.md §8.5)
  if (data.comment) return { key: 'tasks', glyph: 'tasks' }; // a comment in a task of the tasks app (project app stage 3)
  const connector = data.outbound?.connector ?? '';
  if (connector.startsWith('telegram_')) return { key: connector, glyph: 'telegram' };
  if (connector.startsWith('whatsapp_')) return { key: connector, glyph: 'whatsapp' };
  if (connector === 'viber') return { key: 'viber', glyph: 'viber' };
  if (connector.startsWith('email_')) return { key: 'email', glyph: 'mail' };
  if (connector === 'sms') return { key: 'phone', glyph: 'sms' };
  if (event?.kind === 'sms') return { key: 'phone', glyph: 'sms' };
  if (event?.kind === 'call') return { key: 'phone', glyph: 'call' };
  return { key: 'me', glyph: 'note' };
}

// The owner's looks (`channel_looks` of the capture config), kept here for the places that draw a channel without being
// handed them — message heads, recipient tiles (app.js sets them, channelsettings.js on every change).
let stored = {};
let revision = 0;
export const setChannelLooks = (looks) => { stored = looks ?? {}; revision++; };
export const channelLooks = () => stored;
export const channelLooksRevision = () => revision;

// { key, glyph } of a reply chat's account: `by` / `pl` (Telegram), `whatsapp_pl`, `viber`, `sms`.
export function accountInfo(account) {
  const name = String(account);
  if (name === 'viber') return { key: 'viber', glyph: 'viber' };
  if (name === 'sms') return { key: 'phone', glyph: 'sms' };
  if (name === 'phone' || name === 'android_phone' || name === 'call') return { key: 'phone', glyph: 'call' };
  if (name === 'tasks') return { key: 'tasks', glyph: 'tasks' };
  if (name === 'me') return { key: 'me', glyph: 'note' };
  if (name.startsWith('whatsapp_')) return { key: name, glyph: 'whatsapp' };
  if (name === 'email' || name.startsWith('email_')) return { key: 'email', glyph: 'mail' };
  if (name === 'telegram' || name === 'whatsapp') return { key: name, glyph: name };
  if (name.startsWith('telegram_')) return { key: name.replace(/^telegram_user_/, 'telegram_'), glyph: 'telegram' };
  return { key: `telegram_${name}`, glyph: 'telegram' };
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
    index: ['telegram', 'whatsapp'].includes(family) ? account.toUpperCase() : '',
    label: own.label ?? known?.label ?? '',
    image: own.icon ?? null,
  };
}

const SVG = 'http://www.w3.org/2000/svg';

// The icon alone: a coloured circle with the white mark, or the owner's own image.
function channelDrawing(look, size) {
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

export function channelIcon(look, size = 22) {
  const node = document.createElement('span');
  node.className = 'chan-glyph';
  node.style.setProperty('--chan-size', `${size}px`);
  node.append(channelDrawing(look, size));
  if (look.index) {
    const index = document.createElement('span');
    index.className = 'chan-index';
    index.textContent = look.index;
    if (String(look.index).length > 2) node.style.setProperty('--chan-more', String(String(look.index).length - 2)); // feed.css moves the name
    node.append(index);
  }
  return node;
}

// Original message metadata keeps accounts distinct even in a combined conversation.
export function conversationChannelInfos(conversation) {
  const infos = new Map();
  for (const view of conversation?.views ?? []) {
    if (view.deleted) continue;
    const info = channelInfo(view.event);
    if (info.key !== 'me') infos.set(info.key, info);
  }
  return [...infos.values()];
}

// The icon with its caption to the right: <span class="chan"> icon [label] </span>.
export function channelBadge(info, looks = stored, size = 22) {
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
