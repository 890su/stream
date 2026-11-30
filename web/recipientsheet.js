// The long-press list of recipients on «Отправить» (CONCEPT.md §5, 2026-11-24): a small sheet over the input row with
// the open task card's people and each of their chats, and the task's comment; a tap on a row chooses it (the composer
// then sends), a tap outside, Esc or the system back closes it. The same sheet chooses a tile's channel (`heading`
// «Канал», cardpick.js).
import { backStack } from './backclose.js';

export function openRecipientSheet(options, pick, heading = 'Кому отправить') {
  const layer = document.createElement('div');
  layer.className = 'recipient-sheet-layer';
  const sheet = document.createElement('div');
  sheet.className = 'recipient-sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', heading);
  const title = document.createElement('p');
  title.className = 'recipient-sheet-title';
  title.textContent = heading;
  sheet.append(title);
  const remove = () => { layer.remove(); document.removeEventListener('keydown', onKey); };
  const release = backStack?.opened(remove); // the system back (Android) closes the sheet, not the card under it
  const close = () => { remove(); release?.(); };
  const onKey = (event) => { if (event.key === 'Escape') close(); };
  for (const option of options) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'recipient-sheet-row';
    row.textContent = option.label;
    row.onclick = () => { close(); pick(option); };
    sheet.append(row);
  }
  layer.onclick = (event) => { if (event.target === layer) close(); };
  document.addEventListener('keydown', onKey);
  layer.append(sheet);
  document.body.append(layer);
  sheet.querySelector('button')?.focus();
}
