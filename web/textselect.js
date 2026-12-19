// A part of a message (owner, 2026-12-19): a second long press on a message whose menu is open selects the word under the finger; the
// selection's handles move it as anywhere on the phone, and a bar over it copies, forwards or quotes the part in a reply. With a mouse the
// text is selected as usual and the same bar comes. A tap outside, ✕ or the system back ends it.
import { backStack } from './backclose.js';

const TEXT = '.text, .rich-document, .note-copy, .note-title';
const WORD = /[\p{L}\p{N}_]/u;

// Pure: [start, end] of the word around `offset` in `text`; the character at `offset` when it is no letter.
export function wordAt(text, offset) {
  const at = Math.max(0, Math.min(offset, text.length - 1));
  if (!text.length) return [0, 0];
  if (!WORD.test(text[at] ?? '') && WORD.test(text[at - 1] ?? '')) return wordAt(text, at - 1); // the finger just after a word
  if (!WORD.test(text[at] ?? '')) return [at, at + 1];
  let start = at;
  let end = at + 1;
  while (start > 0 && WORD.test(text[start - 1])) start -= 1;
  while (end < text.length && WORD.test(text[end])) end += 1;
  return [start, end];
}

function caretAt(x, y) {
  if (document.caretPositionFromPoint) { const at = document.caretPositionFromPoint(x, y); return at && { node: at.offsetNode, offset: at.offset }; }
  const range = document.caretRangeFromPoint?.(x, y);
  return range && { node: range.startContainer, offset: range.startOffset };
}

const button = (text, label, onClick) => {
  const node = document.createElement('button');
  node.type = 'button'; node.textContent = text; node.setAttribute('aria-label', label);
  node.addEventListener('pointerdown', (event) => event.preventDefault()); // a press keeps the selection
  node.addEventListener('click', (event) => { event.stopPropagation(); onClick(); });
  return node;
};

// `getView(id)`; `onCopy(text)`, `onForward(view, text)`, `onQuote(view, text)`.
export function setupTextSelect({ getView, onCopy, onForward, onQuote }) {
  const bar = document.createElement('div');
  bar.className = 'text-select-bar';
  bar.hidden = true;
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Выделенный текст');
  document.body.append(bar);
  let bubble = null; // the message in selection mode (touch)
  let release = null;

  // The selection, when it lies inside the text of one message: { bubble, view, text, rect }.
  function current() {
    const selection = window.getSelection?.();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
    const range = selection.getRangeAt(0);
    const start = (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement)?.closest('.bubble, .note-card');
    const end = (range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement)?.closest('.bubble, .note-card');
    if (!start || start !== end) return null;
    const view = getView(start.dataset.id);
    const text = selection.toString().trim();
    return view && text ? { bubble: start, view, text, rect: range.getBoundingClientRect() } : null;
  }
  const act = (run) => () => { const chosen = current(); if (!chosen) return; end(); run(chosen); };
  bar.append(
    button('Копировать', 'Копировать выделенное', act(({ text }) => onCopy(text))),
    button('Переслать', 'Переслать выделенное', act(({ view, text }) => onForward(view, text))),
    button('Цитировать', 'Ответить с цитатой', act(({ view, text }) => onQuote(view, text))),
    button('Всё', 'Выделить весь текст', () => { const block = (bubble ?? current()?.bubble)?.querySelector(TEXT); if (block) window.getSelection().selectAllChildren(block); }),
    button('✕', 'Закончить выделение', () => end()),
  );

  function place() {
    const chosen = current();
    if (!chosen) { bar.hidden = true; return; }
    bar.hidden = false;
    const { rect } = chosen;
    const width = bar.offsetWidth;
    const height = bar.offsetHeight;
    const x = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left + rect.width / 2 - width / 2));
    // Above the selection; below it when there is no room (the phone's own menu and handles stay free around the text).
    const y = rect.top - height - 44 > 8 ? rect.top - height - 44 : Math.min(window.innerHeight - height - 8, rect.bottom + 36);
    bar.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
  document.addEventListener('selectionchange', () => requestAnimationFrame(place));
  window.addEventListener('resize', () => place());
  document.addEventListener('scroll', () => place(), { capture: true, passive: true });

  function end() {
    bar.hidden = true;
    if (bubble) { bubble.classList.remove('text-select'); bubble = null; }
    window.getSelection?.()?.removeAllRanges();
    release?.(); release = null;
  }
  // A tap outside the message and the bar ends it.
  document.addEventListener('pointerdown', (event) => {
    if (!bubble || bubble.contains(event.target) || bar.contains(event.target)) return;
    end();
  }, true);

  // The second long press: the word under the finger, or the whole text when the finger is not on it.
  function begin(target, x, y) {
    end();
    const block = target.querySelector(TEXT);
    if (!block) return false;
    bubble = target;
    bubble.classList.add('text-select');
    release = backStack?.opened(end) ?? null;
    const caret = caretAt(x, y);
    const range = document.createRange();
    if (caret?.node?.nodeType === 3 && block.contains(caret.node)) {
      const [start, finish] = wordAt(caret.node.textContent, caret.offset);
      range.setStart(caret.node, start); range.setEnd(caret.node, finish);
    } else range.selectNodeContents(block);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    navigator.vibrate?.(10);
    place();
    return true;
  }

  return { begin, end, active: (node) => Boolean(bubble) && node === bubble };
}
