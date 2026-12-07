// The parts the morning planning and the weekly review windows share (morningreview.js, weekreview.js): a sheet with
// a head, a section title, a task line that opens the task, and a row of choices that each act once and take the line
// away. The evening review (dayreview.js) builds its own.

export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(className, text, onClick, label) {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onClick;
  if (label) node.setAttribute('aria-label', label);
  return node;
}

// A modal sheet: { dialog, body }. It leaves the page when closed.
export function reviewDialog(title, className) {
  const dialog = element('dialog', `sheet day-review ${className}`);
  dialog.setAttribute('aria-label', title);
  const head = element('div', 'sheet-head');
  head.append(element('h2', 'sheet-title', title), button('icon-button sheet-close', '✕', () => dialog.close(), 'Закрыть'));
  const body = element('div', 'sheet-body');
  dialog.append(head, body);
  dialog.addEventListener('close', () => dialog.remove());
  return { dialog, body };
}

export const section = (text) => element('p', 'picker-section', text);

// A line: the title (opens it) and a quiet meta.
export function itemLine(title, meta, onOpen) {
  const node = element('div', 'day-review-row');
  node.append(button('link-button day-review-title', title, onOpen), ...(meta ? [element('span', 'details-meta', meta)] : []));
  return node;
}

// Choices under a line: [{ label, run }] — a choice runs, then the line goes (`keep: true` leaves it).
export function choices(node, items, onDone = () => {}) {
  const row = element('div', 'chips day-review-acts');
  for (const item of items) {
    row.append(button('chip suggest', item.label, () => {
      item.run?.();
      if (!item.keep) { node.remove(); onDone(item); }
    }));
  }
  node.append(row);
  return row;
}
