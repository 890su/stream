// Links in message text (owner, 2026-12-19): web addresses (with or without http, www or a bare domain), e-mail, phone numbers and
// Telegram nicks become links — a site opens in a new tab, mail in the mail app, a number in the phone's dialer, @nick in Telegram.
// `linkParts` is pure (tested in node); `linkify` makes the DOM. Text goes in only as text nodes.

// Top-level domains a bare «site.pl» is taken as an address with; anything else needs http or www.
const TLDS = 'com|net|org|info|biz|pl|by|ru|ua|eu|de|lt|lv|ee|kz|cz|sk|uk|us|io|me|dev|app|ai|co|tv|site|online|shop|store|pro|top|xyz|su|рф|бел';
const PATTERN = new RegExp([
  String.raw`(?<url>\b(?:https?:\/\/|www\.)[^\s<>"«»]+)`,
  String.raw`(?<mail>[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,})`,
  String.raw`(?<domain>(?<![\p{L}\p{N}@._-])(?:[\p{L}\p{N}-]+\.)+(?:${TLDS})(?![\p{L}\p{N}-])(?:\/[^\s<>"«»]*)?)`,
  String.raw`(?<nick>(?<![\p{L}\p{N}_@./])@[A-Za-z][A-Za-z0-9_]{3,31}(?![\w@]|\.\w))`,
  String.raw`(?<phone>(?<![\p{L}\p{N}+/.-])\+?\d[\d ()\u00a0.-]{6,20}\d(?![\p{L}\p{N}]))`,
].join('|'), 'giu');

// Punctuation that closes a sentence is not part of an address; a closing bracket stays only when the address opened one.
function trimTail(text) {
  let end = text.length;
  while (end > 0) {
    const char = text[end - 1];
    if ('.,;:!?\'"»…'.includes(char)) { end -= 1; continue; }
    if (char === ')' && (text.slice(0, end).match(/\(/g) ?? []).length < (text.slice(0, end).match(/\)/g) ?? []).length) { end -= 1; continue; }
    break;
  }
  return text.slice(0, end);
}

// A run of digits is a phone when it has 9–15 digits and looks like one: a leading +, a country code, or groups split by spaces or dashes.
// Dates, sums and order numbers stay text.
function phoneHref(text) {
  const digits = text.replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 15) return null;
  if (/^\d{1,4}[.-]\d{1,2}[.-]\d{2,4}$/.test(text.trim())) return null; // 19.12.2026, 2026-12-19
  const plus = text.startsWith('+');
  if (!plus && !/^(375|48|7|380|80)/.test(digits) && !/[ ()\u00a0-]/.test(text)) return null;
  return `tel:${plus ? '+' : ''}${digits}`;
}

// [{ text } | { text, href, kind: 'url' | 'mail' | 'phone' | 'nick' }]
export function linkParts(text) {
  const parts = [];
  let at = 0;
  const plain = (to) => { if (to > at) parts.push({ text: text.slice(at, to) }); };
  for (const match of String(text ?? '').matchAll(PATTERN)) {
    const { url, mail, domain, nick, phone } = match.groups;
    let piece = match[0];
    let link = null;
    if (url || domain) {
      piece = trimTail(piece);
      if (!piece.includes('.')) continue;
      link = { href: /^https?:\/\//i.test(piece) ? piece : `https://${piece}`, kind: 'url' };
    } else if (mail) link = { href: `mailto:${piece}`, kind: 'mail' };
    else if (nick) link = { href: `https://t.me/${piece.slice(1)}`, kind: 'nick' };
    else if (phone) {
      piece = piece.trim();
      const href = phoneHref(piece);
      if (href) link = { href, kind: 'phone' };
    }
    if (!link) continue;
    plain(match.index);
    parts.push({ text: piece, ...link });
    at = match.index + piece.length;
  }
  plain(text.length);
  return parts;
}

// Text with its links, ready to append. A press on a link does not reach the bubble (no menu, no selection).
export function linkify(text) {
  const fragment = document.createDocumentFragment();
  for (const part of linkParts(text)) {
    if (!part.href) { fragment.append(document.createTextNode(part.text)); continue; }
    const link = document.createElement('a');
    link.textContent = part.text;
    link.href = part.href;
    link.className = `text-link ${part.kind}`;
    if (part.kind === 'url' || part.kind === 'nick') { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
    link.addEventListener('click', (event) => event.stopPropagation());
    fragment.append(link);
  }
  return fragment;
}
