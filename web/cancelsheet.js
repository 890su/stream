// «Отменить» asks «Причина» (owner, 2026-12-06: «результат может быть даже когда задача отменена — причина»): reasons
// from registry/tasks.json (`cancel_reasons`), own words or none. The reason is the report's result (`note`) and shows
// as «Причина: …» on the task page. `cancelChange` is pure (tested in node); `openCancelSheet` draws the window.
import { backStack } from './backclose.js';

// The change of a cancel with an optional reason; a report filled before keeps its fields, its gaps are no longer asked.
export function cancelChange(task, reason) {
  const text = String(reason ?? '').trim().slice(0, 500);
  if (!text) return { status: 'cancelled' };
  const { missing: _gaps, ...before } = task.report ?? {};
  return { status: 'cancelled', report: { ...before, note: text, missing: [] } };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// deps: { reasons — the registry's list, pick(reason | '') — the cancel goes through with it }.
export function openCancelSheet(task, { reasons = [], pick }) {
  const layer = element('div', 'recipient-sheet-layer cancel-layer');
  const sheet = element('form', 'recipient-sheet cancel-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', `Отменить задачу ${task.title}`);
  const remove = () => { layer.remove(); document.removeEventListener('keydown', onKey); };
  const release = backStack?.opened(remove);
  const close = () => { remove(); release?.(); };
  const onKey = (event) => { if (event.key === 'Escape') close(); };
  const choose = (reason) => { close(); pick(reason); };
  sheet.append(element('p', 'recipient-sheet-title', `Отменить «${task.title}»: причина?`));
  const chips = element('div', 'cancel-reasons');
  for (const reason of reasons) {
    const chip = element('button', 'chip suggest', reason);
    chip.type = 'button';
    chip.onclick = () => choose(reason);
    chips.append(chip);
  }
  const own = Object.assign(element('input', 'details-input cancel-own'), { type: 'text', placeholder: 'Своими словами', maxLength: 500, enterKeyHint: 'done' });
  own.setAttribute('aria-label', 'Причина своими словами');
  const actions = element('div', 'done-card-actions');
  const submit = element('button', 'primary', 'Отменить задачу');
  submit.type = 'submit';
  const none = element('button', 'link-button', 'Без причины');
  none.type = 'button';
  none.onclick = () => choose('');
  const back = element('button', 'link-button', 'Не отменять');
  back.type = 'button';
  back.onclick = close;
  actions.append(submit, none, back);
  sheet.onsubmit = (event) => { event.preventDefault(); if (!own.value.trim()) { own.focus(); return; } choose(own.value); };
  sheet.append(chips, own, actions);
  layer.onclick = (event) => { if (event.target === layer) close(); };
  document.addEventListener('keydown', onKey);
  layer.append(sheet);
  document.body.append(layer);
  chips.querySelector('button')?.focus();
}
