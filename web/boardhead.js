// The head of a board column (board design 2026-12-15, stage 1, after Trello): the title, the count, a section's colour as a
// stripe, and one «⋯» — a task on top, rename, colour, fold, left / right, «Перенести все в…», remove. A double click on a
// section's title renames it; a section's head drags to another place (a mouse: the native drag). A folded column is a
// narrow strip; what is folded is kept in this browser (as the widths of the panels), «Готово» is folded until unfolded.
import { popMenu } from './popmenu.js';
import { icon } from './icons.js';

export const COLUMN_COLORS = [
  { id: 'plain', label: 'Без цвета' }, { id: 'lemon', label: 'Лимонный' }, { id: 'peach', label: 'Персиковый' },
  { id: 'rose', label: 'Розовый' }, { id: 'mint', label: 'Мятный' }, { id: 'sky', label: 'Голубой' }, { id: 'lilac', label: 'Сиреневый' },
];
const KEY = 'stream.boardFolds';
// «1 задача», «2 задачи», «5 задач».
export const tasksWord = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'задача' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'задачи' : 'задач'}`;

function readFolds() {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; }
}

// Is the column folded: what the person chose, else «Готово» folded and the rest open. Pure on `folds`.
export function isFolded(folds, projectId, column) {
  const chosen = folds[`${projectId}:${column.id}`];
  return chosen === undefined ? column.kind === 'done' : Boolean(chosen);
}
export const columnFolded = (projectId, column) => isFolded(readFolds(), projectId, column);
export function setFolded(projectId, column, folded) {
  const folds = readFolds();
  folds[`${projectId}:${column.id}`] = folded;
  try { localStorage.setItem(KEY, JSON.stringify(folds)); } catch { /* private mode: the fold lasts until redraw */ }
}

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
  if (label) { node.title = label; node.setAttribute('aria-label', label); }
  return node;
}

// ctx: { project, column, columns (all of the board), section (the project's section of a section column, else null),
// count, limit (a number or null: «3/5», red above it), onLimit(), onFold(folded), onRename(), onColor(id), onMove(step), onMoveAll(targetId), onRemove(), onAddTop(),
// onDragStart(), onDropBefore(sectionId) }.
export function columnHead(ctx) {
  const { column, section } = ctx;
  const head = element('div', 'board-col-head');
  const title = element('span', 'board-col-title', column.title);
  if (section) {
    title.ondblclick = () => ctx.onRename();
    title.title = 'Двойной щелчок — переименовать';
  }
  const over = ctx.limit && ctx.count > ctx.limit;
  const counter = element('span', `board-col-count${over ? ' over' : ''}`, ctx.limit ? `${ctx.count}/${ctx.limit}` : String(ctx.count));
  if (ctx.limit) counter.title = over ? `Больше лимита: ${ctx.count} из ${ctx.limit}` : `Лимит колонки: ${ctx.limit}`;
  head.append(title, counter);

  const menu = () => {
    const items = [];
    if (ctx.onAddTop) items.push({ icon: 'plus', label: 'Задача наверх', run: ctx.onAddTop });
    if (section) {
      items.push({ icon: 'edit', label: 'Переименовать', run: ctx.onRename });
      items.push({ icon: 'palette', label: 'Цвет…', run: () => popMenu(more, COLUMN_COLORS.map((option) => ({ icon: (section.color ?? 'plain') === option.id ? 'check' : 'palette', label: option.label, run: () => ctx.onColor(option.id) }))) });
    }
    if (ctx.onLimit) items.push({ icon: 'alert', label: ctx.limit ? `Лимит: ${ctx.limit}…` : 'Лимит…', run: ctx.onLimit });
    items.push({ icon: 'chevron', label: 'Свернуть', run: () => ctx.onFold(true) });
    if (section && ctx.onMove) {
      const at = ctx.project.sections.indexOf(section);
      if (at > 0) items.push({ icon: 'back', label: 'Левее', run: () => ctx.onMove(-1) });
      if (at < ctx.project.sections.length - 1) items.push({ icon: 'next', label: 'Правее', run: () => ctx.onMove(1) });
    }
    const targets = ctx.columns.filter((other) => other.id !== column.id && other.kind !== 'done');
    if (ctx.count && targets.length) {
      items.push({ icon: 'board', label: 'Перенести все в…', run: () => popMenu(more, targets.map((other) => ({ icon: 'board', label: other.title, hint: tasksWord(ctx.count), run: () => ctx.onMoveAll(other.id) }))) });
    }
    if (section) items.push({ icon: 'trash', label: 'Убрать колонку', run: ctx.onRemove });
    popMenu(more, items);
  };
  const more = button('icon-button board-col-more', '', menu, `Колонка «${column.title}»`);
  more.setAttribute('aria-haspopup', 'menu');
  more.append(icon('more'));
  head.append(more);

  if (section && ctx.onDropBefore) {
    head.draggable = true;
    head.addEventListener('dragstart', (event) => {
      event.dataTransfer?.setData('text/x-board-col', section.id);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
      head.closest('.board-col')?.classList.add('dragging-col');
    });
    head.addEventListener('dragend', () => head.closest('.board-col')?.classList.remove('dragging-col'));
  }
  return head;
}

// A folded column: a narrow strip, the title from top to bottom and the count; a tap unfolds it.
export function foldedColumn(column, count, onOpen) {
  const strip = button('board-col-folded', '', onOpen, `Развернуть «${column.title}»`);
  strip.append(element('span', 'board-col-count', String(count)), element('span', 'board-col-vtitle', column.title));
  return strip;
}
