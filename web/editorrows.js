// The rows of the task editor (Doit.im's edit window, owner 2026-12-02): a light icon at the left, the value or a grey
// placeholder, a blue ⊗ at the right edge to clear. `fieldRow` is the frame; `dropRow` — a row that opens a short list
// (priority, repeat mode); `suggestRow` — chips with ⊗ and a typed field with a list of matches under it (project, context,
// tags, assignee). `matches` is pure (tested in node).
import { icon } from './icons.js';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text, onClick, label) {
  const node = element('button', className, text);
  node.type = 'button';
  node.onclick = onClick;
  if (label) node.setAttribute('aria-label', label);
  return node;
}

// The options whose title has every word of `query` (case-insensitive), the best first (a title that starts with it), at
// most `limit`.
export function matches(options, query, limit = 8) {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (option) => words.every((word) => `${option.title} ${option.sub ?? ''}`.toLowerCase().includes(word));
  const start = (option) => (words.length && option.title.toLowerCase().startsWith(words[0]) ? 0 : 1);
  return options.filter(hit).sort((a, b) => start(a) - start(b)).slice(0, limit);
}

// The frame of a row: the icon, the body, an optional clear button at the right edge.
export function fieldRow(iconName, body, { onClear = null, clearLabel = 'Очистить' } = {}) {
  const row = element('div', 'te-row');
  row.append(icon(iconName, 'te-row-icon'), body);
  if (onClear) row.append(button('te-clear', '', onClear, clearLabel));
  return row;
}

// A row that opens a list: `current` is the shown text (a grey `placeholder` when empty); `items` [{ id, label, on }].
export function dropRow(iconName, { placeholder, current, items, onPick, className = '' }) {
  const host = element('div', `te-drop ${className}`);
  const trigger = button(`te-value${current ? '' : ' empty'}`, current || placeholder, () => { open = !open; draw(); });
  const list = element('div', 'te-menu');
  let open = false;
  const draw = () => {
    list.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    list.replaceChildren(...items.map((item) => {
      const node = button(`te-menu-item${item.on ? ' on' : ''}`, item.label, () => { open = false; draw(); onPick(item.id); });
      if (item.className) node.classList.add(item.className);
      return node;
    }));
  };
  draw();
  host.append(trigger, list);
  return fieldRow(iconName, host);
}

// Chips with ⊗ and the field. `chips` [{ text, onRemove }]; `options()` → [{ id, title, sub }]; `onPick(option)`;
// `onCreate(text)` (optional) takes a typed name nobody has; `multi` keeps the field after a pick (tags).
export function suggestRow(iconName, { placeholder, chips = [], options, onPick, onCreate = null, multi = false, full = false }) {
  const body = element('div', 'te-suggest');
  let editing = false;
  const draw = () => {
    const nodes = chips.map((chip) => {
      const pill = element('span', 'te-pill');
      pill.append(button('te-pill-text', chip.text, () => { if (!multi) { editing = true; draw(); } }, `${chip.text}: изменить`));
      if (multi) pill.append(button('te-pill-x', '×', chip.onRemove, `Убрать ${chip.text}`));
      return pill;
    });
    const showField = !full && (editing || !chips.length);
    if (showField) {
      const wrap = element('div', 'te-field');
      const input = Object.assign(document.createElement('input'), { type: 'text', className: 'te-input', placeholder, enterKeyHint: 'done', autocomplete: 'off' });
      input.setAttribute('aria-label', placeholder);
      const list = element('div', 'te-menu te-list');
      list.hidden = true;
      const choose = (option) => { editing = false; onPick(option); };
      const refresh = () => {
        const found = matches(options(), input.value);
        const typed = input.value.trim();
        const create = onCreate && typed && !found.some((option) => option.title.toLowerCase() === typed.toLowerCase());
        list.replaceChildren(...found.map((option) => {
          const node = button('te-menu-item', '', () => choose(option));
          node.append(element('span', 'te-menu-title', option.title), ...(option.sub ? [element('span', 'te-menu-sub', option.sub)] : []));
          return node;
        }), ...(create ? [button('te-menu-item te-new', `+ ${typed}`, () => { editing = false; onCreate(typed); })] : []));
        list.hidden = !list.childNodes.length;
      };
      input.oninput = refresh;
      input.onfocus = refresh;
      input.onkeydown = (event) => {
        if (event.key === 'Escape') { editing = false; draw(); return; }
        if (event.key !== 'Enter') return;
        event.preventDefault();
        const found = matches(options(), input.value);
        if (found.length === 1 || (found.length && input.value.trim())) choose(found[0]);
        else if (onCreate && input.value.trim()) { editing = false; onCreate(input.value.trim()); }
      };
      wrap.append(input, list);
      body.replaceChildren(...(multi ? nodes : editing ? [] : nodes), wrap);
      if (editing) queueMicrotask(() => input.focus());
    } else body.replaceChildren(...nodes, ...(multi && !full ? [button('te-add', '+', () => { editing = true; draw(); }, `${placeholder}: добавить`)] : []));
  };
  draw();
  return body;
}
