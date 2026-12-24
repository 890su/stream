// Moves the same rich draft and send controls into a modal editor, preserving content, selection and undo history.
import { popup } from './plusmenu.js';
import { icon } from './icons.js';

const button = (label, mark, run) => {
  const node = document.createElement('button'); node.type = 'button'; node.className = 'icon-button';
  node.setAttribute('aria-label', label); node.title = label; node.append(icon(mark)); node.onclick = run;
  node.addEventListener('pointerdown', (event) => event.preventDefault()); return node;
};
export function setupExpandedEditor({ input, action, aiButton, attachButton, writeHost, rich, config }) {
  const trigger = document.querySelector('#expand-button');
  const dialog = document.createElement('dialog'); dialog.className = 'expanded-editor'; dialog.setAttribute('aria-label', 'Редактор сообщения');
  const head = document.createElement('header'); head.className = 'expanded-head';
  const window_ = popup(dialog);
  const back = button('Вернуться к полю ввода', 'back', () => window_.close());
  const title = document.createElement('span'); title.textContent = 'Сообщение';
  const undo = button('Отменить изменение', 'undo', () => { rich.undo(); update(); });
  const redo = button('Повторить изменение', 'redo', () => { rich.redo(); update(); });
  head.append(back, title, undo, redo);
  const body = document.createElement('div'); body.className = 'expanded-body';
  const options = document.createElement('div'); options.className = 'editor-options'; options.hidden = true;
  const foot = document.createElement('footer'); foot.className = 'expanded-tools'; foot.setAttribute('role', 'toolbar'); foot.setAttribute('aria-label', 'Редактирование текста');
  const choose = (items) => {
    options.replaceChildren(...items.map(([label, run]) => {
      const item = document.createElement('button'); item.type = 'button'; item.textContent = label;
      item.addEventListener('pointerdown', (event) => event.preventDefault());
      item.onclick = () => { run(); options.hidden = true; update(); }; return item;
    })); options.hidden = !options.hidden;
  };
  const emoji = button('Смайлы', 'emoji', () => choose(config.emojis.map((value) => [value, () => rich.insert(value)])));
  const format = button('Форматирование текста', 'format', () => choose(config.formats.map((item) => [item.title, () => rich.format(item.tag)])));
  const list = button('Список', 'list', () => choose([['Маркированный список', () => rich.list()], ['Нумерованный список', () => rich.list(true)]]));
  const table = button('Таблица', 'table', () => choose([
    ['Вставить таблицу', () => rich.table(config.table_rows, config.table_columns)],
    ['Добавить строку', () => rich.growTable('row')], ['Добавить столбец', () => rich.growTable('column')],
  ]));
  dialog.append(head, body, options, foot); document.body.append(dialog);
  const draft = document.querySelector('#draft');
  const moving = [input, action, aiButton, attachButton, draft, writeHost]; const slots = new Map();
  let attachClick = null;
  for (const node of moving) { const marker = document.createComment('composer control'); node.before(marker); slots.set(node, marker); }
  const update = () => { undo.disabled = !rich.canUndo(); redo.disabled = !rich.canRedo(); };
  trigger.onclick = () => {
    body.append(draft, input); foot.append(aiButton, emoji, format, list, table, attachButton, action); foot.before(writeHost);
    attachClick = attachButton.onclick; attachButton.onclick = () => document.querySelector('#file-input').click();
    options.hidden = true; title.textContent = input.placeholder ?? 'Сообщение'; window_.show(); input.focus(); update();
  };
  dialog.addEventListener('close', () => { attachButton.onclick = attachClick; for (const node of moving) slots.get(node).after(node); input.style.height = 'auto'; input.dispatchEvent(new Event('input', { bubbles: true })); });
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); window_.close(); });
  input.addEventListener('input', update);
  document.addEventListener('composer:sent', () => { if (dialog.open) window_.close(); });
  return { close: () => dialog.open && window_.close() };
}
