// Adapts the editable draft to the composer's value API and owns undo/redo across inline and expanded editing.
import { readDocument, renderDocument, documentText, hasFormatting } from './richtext.js';
export function setupRichInput(node, { history_limit }) {
  let history = [readDocument(node)]; let cursor = 0;
  let bookmark = null;
  const fire = () => node.dispatchEvent(new Event('input', { bubbles: true }));
  const snapshot = () => {
    const doc = readDocument(node);
    if (JSON.stringify(doc) === JSON.stringify(history[cursor])) return;
    history = [...history.slice(0, cursor + 1), doc].slice(-history_limit); cursor = history.length - 1;
  };
  Object.defineProperty(node, 'value', { get: () => documentText(readDocument(node)), set: (value) => {
    node.textContent = value; snapshot(); if (!value) { history = [readDocument(node)]; cursor = 0; }
  } });
  Object.defineProperty(node, 'placeholder', { get: () => node.dataset.placeholder, set: (value) => { node.dataset.placeholder = value; } });
  const remember = () => { const selection = getSelection(); if (selection?.rangeCount && node.contains(selection.anchorNode)) bookmark = selection.getRangeAt(0).cloneRange(); };
  document.addEventListener('selectionchange', remember);
  const restore = () => {
    node.focus(); const selection = getSelection();
    if (bookmark && node.contains(bookmark.commonAncestorContainer)) { selection.removeAllRanges(); selection.addRange(bookmark); }
    else { const range = document.createRange(); range.selectNodeContents(node); range.collapse(false); selection.removeAllRanges(); selection.addRange(range); }
    return selection.getRangeAt(0);
  };
  function insert(value) {
    const range = restore(); range.deleteContents(); const text = document.createTextNode(value); range.insertNode(text); range.setStartAfter(text); range.collapse(true); remember(); fire();
  }
  node.addEventListener('input', snapshot);
  node.addEventListener('paste', (event) => { event.preventDefault(); insert(event.clipboardData.getData('text/plain')); });
  node.addEventListener('drop', (event) => { event.preventDefault(); if (!event.dataTransfer.files.length) insert(event.dataTransfer.getData('text/plain')); });
  function travel(delta) { const next = cursor + delta; if (next < 0 || next >= history.length) return; cursor = next; renderDocument(history[cursor], node); bookmark = null; fire(); }
  node.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase())) {
      event.preventDefault(); travel(event.key.toLowerCase() === 'y' || event.shiftKey ? 1 : -1);
    }
  });
  return {
    load: (doc) => { renderDocument(doc, node); history = [readDocument(node)]; cursor = 0; bookmark = null; },
    insert, undo: () => travel(-1), redo: () => travel(1), canUndo: () => cursor > 0, canRedo: () => cursor < history.length - 1,
    document: () => { const doc = readDocument(node); return hasFormatting(doc) ? doc : undefined; },
    format: (tag) => {
      const range = restore(); if (range.collapsed) return;
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT); const parts = [];
      while (walker.nextNode()) {
        const text = walker.currentNode; if (!range.intersectsNode(text)) continue;
        const start = text === range.startContainer ? range.startOffset : 0;
        const end = text === range.endContainer ? range.endOffset : text.textContent.length;
        if (end > start) parts.push({ text, start, end });
      }
      for (const { text, start, end } of parts.reverse()) {
        const part = document.createRange(); part.setStart(text, start); part.setEnd(text, end);
        const span = document.createElement(tag); span.append(part.extractContents()); part.insertNode(span);
      }
      bookmark = null; fire();
    },
    list: (ordered = false) => {
      restore(); const doc = readDocument(node);
      for (const block of doc.blocks) if (block.type !== 'table') block.type = ordered ? 'ordered' : 'bullet';
      renderDocument(doc, node); bookmark = null; fire();
    },
    table: (rows, columns) => {
      const table = document.createElement('table');
      for (let r = 0; r < rows; r++) { const row = table.insertRow(); for (let c = 0; c < columns; c++) row.insertCell().append(document.createElement('br')); }
      const range = restore(); let parent = range.endContainer;
      while (parent.parentNode && parent.parentNode !== node) parent = parent.parentNode;
      if (parent.parentNode === node) parent.after(table); else node.append(table);
      bookmark = null; fire();
      const cell = table.rows[0].cells[0]; const next = document.createRange(); next.selectNodeContents(cell); next.collapse(true); getSelection().removeAllRanges(); getSelection().addRange(next);
    },
    growTable: (kind) => {
      restore(); const anchor = getSelection().anchorNode; const table = (anchor.nodeType === 1 ? anchor : anchor.parentElement)?.closest('table');
      if (!table || !node.contains(table)) return;
      if (kind === 'row') { const row = table.insertRow(); for (let i = 0; i < table.rows[0].cells.length; i++) row.insertCell().append(document.createElement('br')); }
      else for (const row of table.rows) row.insertCell().append(document.createElement('br'));
      fire();
    },
  };
}
