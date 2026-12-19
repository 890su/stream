// Delivered / read of the owner's own messages (CONCEPT.md §8.4), since 2026-12-19 on the mark by the time (`tickOf`): ✓ sent,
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

// The mark right of a message's time (owner, 2026-12-19: no line under the message any more): ✓ sent, ✓✓ delivered, ✓✓ accented read;
// ◷ waits, ⓘ not sent. `sent` — the delivery's words («✓ в Telegram») for the hint. { icon, cls, label }.
export function tickOf(view, { queued = null, sent = '' } = {}) {
  const where = String(sent).replace(/^✓\s*/, '').trim();
  const channel = where.startsWith('в ') ? ` ${where}` : where.endsWith('SMS') ? ' по SMS' : where.endsWith('письмом') ? ' письмом' : '';
  const when = (at) => (at ? `, ${timeOf.format(new Date(at))}` : '');
  if (queued?.error) return { icon: 'alert', cls: 'tick-failed', label: 'Не отправлено' };
  if (queued || view.pending) return { icon: 'clock', cls: '', label: 'В очереди' };
  const status = view.delivery?.status;
  if (status === 'failed') return { icon: 'alert', cls: 'tick-failed', label: 'Не отправлено' };
  if (status === 'rejected') return { icon: 'alert', cls: '', label: 'Отменено' };
  if (status && status !== 'done') return { icon: 'clock', cls: '', label: 'Отправляется' };
  if (view.receipt?.state === 'read') return { icon: 'double', cls: 'tick-read', label: `Прочитано${channel}${when(view.receipt.at)}` };
  if (view.receipt?.state === 'delivered') return { icon: 'double', cls: '', label: `Доставлено${channel}${when(view.receipt.at)}` };
  if (status === 'done') return { icon: 'check', cls: '', label: `Отправлено${channel}` };
  return { icon: 'check', cls: '', label: 'Принято' };
}
