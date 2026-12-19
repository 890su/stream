// Reads and renders a small structured rich-text document using safe DOM nodes and a portable plain-text fallback.
import { linkify } from './linkify.js';
const TAGS = { bold: 'strong', italic: 'em', underline: 'u', strike: 's', code: 'code' };
const MARKS = { B: 'bold', STRONG: 'bold', I: 'italic', EM: 'italic', U: 'underline', S: 'strike', STRIKE: 'strike', CODE: 'code' };
export const documentText = (doc) => doc.blocks.map((block, index) => block.type === 'table' ? (block.rows ?? []).map((row) => row.join('\t')).join('\n')
  : `${block.type === 'bullet' ? '• ' : block.type === 'ordered' ? `${index + 1}. ` : ''}${block.runs.map((run) => run.text).join('')}`).join('\n');

export function readDocument(root) {
  const blocks = [];
  let loose = [];
  function runs(node, marks = []) {
    if (node.nodeType === 3) return node.textContent ? [{ text: node.textContent, ...(marks.length ? { marks } : {}) }] : [];
    if (node.nodeName === 'BR') return [{ text: '\n', ...(marks.length ? { marks } : {}) }];
    const mark = MARKS[node.nodeName];
    const next = mark ? [...new Set([...marks, mark])] : marks;
    return [...node.childNodes].flatMap((child) => runs(child, next));
  }
  const flush = () => { if (loose.length) blocks.push({ type: 'paragraph', runs: loose }); loose = []; };
  for (const child of root.childNodes) {
    if (child.nodeName === 'TABLE') {
      flush(); blocks.push({ type: 'table', runs: [], rows: [...child.rows].map((row) => [...row.cells].map((cell) => cell.textContent)) });
    } else if (['UL', 'OL'].includes(child.nodeName)) {
      flush(); for (const item of child.children) blocks.push({ type: child.nodeName === 'UL' ? 'bullet' : 'ordered', runs: runs(item) });
    } else if (['DIV', 'P', 'H1', 'H2', 'H3'].includes(child.nodeName)) {
      flush(); const content = runs(child); if (content.length === 1 && content[0].text === '\n') content[0].text = '';
      blocks.push({ type: child.nodeName.startsWith('H') ? 'heading' : 'paragraph', runs: content });
    } else loose.push(...runs(child));
  }
  flush();
  return { version: 1, blocks };
}

// `links` — addresses, mail, phones and nicks as links (a message on screen, not the editor).
export function renderDocument(doc, root = document.createElement('div'), { links = false } = {}) {
  root.replaceChildren();
  let list = null;
  for (const block of doc.blocks) {
    if (block.type === 'table') {
      list = null; const table = document.createElement('table');
      for (const row of block.rows ?? []) { const tr = table.insertRow(); for (const text of row) tr.insertCell().textContent = text; }
      root.append(table); continue;
    }
    const grouped = ['bullet', 'ordered'].includes(block.type);
    const tag = block.type === 'ordered' ? 'OL' : 'UL';
    if (grouped && list?.nodeName !== tag) { list = document.createElement(tag); root.append(list); }
    if (!grouped) list = null;
    const line = document.createElement(grouped ? 'li' : block.type === 'heading' ? 'h3' : 'p');
    for (const run of block.runs) {
      let node = links && !(run.marks ?? []).includes('code') ? linkify(run.text) : document.createTextNode(run.text);
      for (const mark of run.marks ?? []) if (TAGS[mark]) { const parent = document.createElement(TAGS[mark]); parent.append(node); node = parent; }
      line.append(node);
    }
    if (!line.childNodes.length) line.append(document.createElement('br'));
    (list ?? root).append(line);
  }
  return root;
}

export const hasFormatting = (doc) => doc.blocks.some((block) => block.type !== 'paragraph' || block.runs.some((run) => run.marks?.length));
