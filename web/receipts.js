// Delivered / read under the owner's own bubbles (CONCEPT.md §8.4): ✓ sent (the reply's delivery line, tgbubble.js),
// ✓✓ доставлено, ✓✓ прочитано (accented). The receipt comes from projection.js (`view.receipt`); text is pure and
// tested in node, the line builds DOM through textContent only.

const WORD = { delivered: 'доставлено', read: 'прочитано' };
const timeOf = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// «✓✓ прочитано в Telegram» from a reply's «✓ в Telegram»; «✓✓ доставлено» alone for a message written on the phone.
export function receiptText(receipt, sentText = '') {
  const word = WORD[receipt?.state];
  if (!word) return '';
  const where = String(sentText).replace(/^✓\s*/, '').trim();
  return `✓✓ ${word}${where.startsWith('в ') ? ` ${where}` : ''}`;
}

// The hint over the line: when it came.
export const receiptHint = (receipt) => (receipt?.at && WORD[receipt.state] ? `${WORD[receipt.state][0].toUpperCase()}${WORD[receipt.state].slice(1)} ${timeOf.format(new Date(receipt.at))}` : '');

// Fills a delivery line with the receipt: its text, its class (`receipt-read` is accented) and the hint.
export function applyReceipt(line, receipt, sentText = '') {
  const text = receiptText(receipt, sentText);
  if (!text) return line;
  line.textContent = text;
  line.classList.add(`receipt-${receipt.state}`);
  line.title = receiptHint(receipt);
  return line;
}

// A message the owner wrote on the phone has no delivery line: one appears once a receipt came.
export function receiptLine(view) {
  if (!view.receipt) return null;
  const line = document.createElement('div');
  line.className = 'tg-delivery';
  return applyReceipt(line, view.receipt);
}
