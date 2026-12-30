// «Готово» from a chat's task line (owner, 2026-12-30; docs/plans/2026-12-30-chat-section-design.md): before the task closes,
// a window asks how it went — «Успешно» (the default) or «Неуспешно» (`outcome`) — and for the report: words («Результат»),
// «Не нужен» (nothing waits later) or «Позже» (the report waits in `report.missing` for the evening and «Не учтено», as a
// one-tap close did). Elsewhere «Готово» stays one tap. `sheetChange` is pure (tested in node).
import { closeChange } from './taskactions.js';
import { element, button } from './dom.js';

// The closing change. `choice` — 'save' (with `text`), 'none' or 'later'; `keys` — the report fields of the task's template.
export function sheetChange(task, { outcome = 'success', choice = 'later', text = '' } = {}, keys = []) {
  const words = String(text).trim();
  const { missing: _missing, ...filled } = task.report ?? {};
  const base = choice === 'none' ? { status: 'done', proposed: null, report: { ...filled, missing: [] } }
    : closeChange(keys, choice === 'save' && words ? { ...task.report, note: words } : task.report);
  return { ...base, outcome };
}

// The window; resolves { outcome, choice, text } or null when closed without a choice.
export function openDoneSheet(task) {
  return new Promise((resolve) => {
    const dialog = element('dialog', 'sheet done-sheet');
    dialog.setAttribute('aria-label', `Готово: ${task.title}`);
    let outcome = 'success';
    let result = null;
    const head = element('header', 'sheet-head');
    head.append(element('h2', '', `Готово: «${task.title}»`), button('icon-button done-sheet-close', '×', () => dialog.close(), 'Закрыть, не закрывая задачу'));
    const ways = element('div', 'done-sheet-outcome');
    ways.setAttribute('role', 'group');
    ways.setAttribute('aria-label', 'Итог');
    const way = (value, label) => {
      const node = button('chip', label, () => { outcome = value; paint(); });
      node.dataset.outcome = value;
      return node;
    };
    ways.append(way('success', 'Успешно'), way('failure', 'Неуспешно'));
    const text = element('textarea', 'details-input done-sheet-text');
    text.placeholder = 'Отчёт о выполнении';
    text.rows = 3;
    text.maxLength = 2000;
    text.setAttribute('aria-label', 'Отчёт о выполнении');
    const finish = (choice) => { result = { outcome, choice, text: text.value }; dialog.close(); };
    const later = button('link-button', 'Позже', () => finish('later'), 'Отчёт позже');
    const main = button('chip suggest done-sheet-main', 'Не нужен', () => finish(text.value.trim() ? 'save' : 'none'));
    const acts = element('div', 'done-sheet-acts');
    acts.append(later, main);
    function paint() {
      for (const node of ways.children) node.setAttribute('aria-pressed', String(node.dataset.outcome === outcome));
      main.textContent = text.value.trim() ? 'Готово' : 'Не нужен';
      main.setAttribute('aria-label', text.value.trim() ? 'Закрыть задачу с отчётом' : 'Закрыть задачу, отчёт не нужен');
    }
    text.oninput = paint;
    text.onkeydown = (event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); finish(text.value.trim() ? 'save' : 'none'); } };
    paint();
    const body = element('div', 'sheet-body done-sheet-body');
    body.append(ways, text, acts);
    dialog.append(head, body);
    dialog.addEventListener('close', () => { dialog.remove(); resolve(result); });
    document.body.append(dialog);
    dialog.showModal();
    if (matchMedia('(pointer: fine)').matches) text.focus();
  });
}
