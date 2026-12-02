// The paging of the conversation list (convfilter.js groups): the first rows, «Загрузить ещё» at the end, and going on
// down past the end adds more (from older history when the loaded part runs out). It was the folded «Архив» divider under
// the queue until 2026-12-02; the archive is a group of its own now, and every group pages the same way. A redraw keeps
// the row being read in place (scrollpin.js).
import { rowOnScreen } from './scrollpin.js';

const PAGE = 30;
const NEAR_END = 160;

function element(tag, className, text, row) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  if (row) node.dataset.row = row;
  if (tag === 'button') node.type = 'button';
  return node;
}

// `render(options)` — the queue's redraw (queuepanel.js); `active()` — the queue is on screen; `hasOlder`, `loadOlder` —
// the journal's pages (feedpage.js).
export function createArchive({ scroller, list, render, active, hasOlder, loadOlder }) {
  let shown = PAGE;
  let total = 0;
  let group = '';
  let growing = false;
  let fromHistory = true; // older journal pages may add rows to this group

  // The rows to show: `items` in their order, `tile(item)` builds a row; `key` names the group — another group starts
  // from the first page again. [«Загрузить ещё»] ends them when there is more.
  function nodes(items, tile, key = '', older = true) {
    if (key !== group) { group = key; shown = PAGE; }
    total = items.length;
    fromHistory = older;
    const children = items.slice(0, shown).map(tile);
    if (total > shown || (older && hasOlder())) {
      const more = element('button', 'link-button archive-more', 'Загрузить ещё', 'archive-more');
      more.onclick = () => void grow();
      children.push(more);
    }
    return children;
  }

  // More below: from what is loaded, else from older history (a few pages, until there is more to show). The row being
  // read stays in place: the rows appear under it and the scroll goes on into them — no jump.
  async function grow() {
    if (growing || !active()) return;
    growing = true;
    try {
      for (let pages = 0; total <= shown && fromHistory && hasOlder() && pages < 5; pages += 1) await loadOlder();
      if (total <= shown) return;
      shown += PAGE;
      await render({ quiet: true, pin: rowOnScreen(scroller, list, null, '.conv-tile') });
    } finally { growing = false; }
  }

  // Going on down: scrolling down near the end, a wheel or a pull at the very end.
  const toEnd = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
  let lastTop = scroller.scrollTop;
  scroller.addEventListener('scroll', () => {
    const downward = scroller.scrollTop > lastTop;
    lastTop = scroller.scrollTop;
    if (active() && downward && toEnd() < NEAR_END) void grow();
  }, { passive: true });
  scroller.addEventListener('wheel', (event) => { if (event.deltaY > 0 && toEnd() <= 1 && active()) void grow(); }, { passive: true });
  let pullFrom = null;
  scroller.addEventListener('touchstart', (event) => { pullFrom = toEnd() <= 1 ? event.touches[0].clientY : null; }, { passive: true });
  scroller.addEventListener('touchmove', (event) => {
    if (pullFrom !== null && pullFrom - event.touches[0].clientY > 48 && active()) { pullFrom = null; void grow(); }
  }, { passive: true });

  return { nodes };
}
