// Message actions: a tap opens the action panel; a long press (or Ctrl/Shift+click) selects messages for bulk
// actions (select.js). Right click and the menu key also open the panel.
import { backStack } from './backclose.js';
import { isNote } from './notes.js';

const LONG_PRESS_MS = 450;
const MOVE_CANCEL_PX = 10;
const GAP_PX = 8;

// A message of a chat with people (Telegram, a reply sent there, a call or an SMS), not an own note.
export const inChat = (view) => Boolean(view.event.payload?.data?.telegram || view.event.payload?.data?.viber || view.event.payload?.data?.whatsapp
  || view.event.payload?.data?.outbound || view.event.kind === 'call' || view.event.kind === 'sms');

export function setupActions({ list, getView, onAction }) {
  const layer = document.querySelector('#action-layer');
  const panel = document.querySelector('#action-panel');
  const archiveButton = panel.querySelector('[data-op="archive"]');
  let selected; // the bubble the panel belongs to
  let gesture; // { x, y, timer } of a possible long press
  let suppressClick = false;

  function place(bubble) {
    const box = bubble.getBoundingClientRect();
    const height = panel.offsetHeight;
    const width = panel.offsetWidth;
    const top = document.querySelector('.topbar').getBoundingClientRect().bottom + GAP_PX;
    const bottom = document.querySelector('.composer-area').getBoundingClientRect().top - GAP_PX;
    let y = box.top - height - GAP_PX;
    if (y < top) y = Math.min(box.bottom + GAP_PX, bottom - height);
    const x = Math.min(Math.max(GAP_PX, box.right - width), window.innerWidth - width - GAP_PX);
    panel.style.transform = `translate(${Math.round(x)}px, ${Math.round(Math.max(top, y))}px)`;
  }

  function open(bubble) {
    const view = getView(bubble.dataset.id);
    if (!view) return;
    close();
    selected = bubble;
    const archived = view.archived;
    archiveButton.querySelector('span').textContent = archived ? 'Вернуть' : 'В архив';
    archiveButton.setAttribute('aria-label', archived ? 'Вернуть из архива' : 'В архив');
    // A call has no text and an SMS text is not the owner's to rewrite (CONCEPT.md §8.1).
    // Someone else's Telegram message is not the owner's to rewrite either (CONCEPT.md §8.2).
    const telegram = view.event.payload?.data?.telegram ?? view.event.payload?.data?.viber ?? view.event.payload?.data?.whatsapp;
    panel.querySelector('[data-op="edit"]').hidden = view.event.kind === 'call' || view.event.kind === 'sms' || Boolean(telegram && view.event.author !== 'me')
      || Boolean(view.event.payload?.data?.outbound);
    // A chat message can go into a conversation of its own and back; own notes split by their tasks.
    const splitButton = panel.querySelector('[data-op="split"]');
    splitButton.hidden = !inChat(view);
    splitButton.querySelector('span').textContent = view.split ? 'В чат' : 'Отдельно';
    splitButton.setAttribute('aria-label', view.split ? 'Вернуть в чат' : 'Отдельным чатом');
    // What the row under each message used to hold (review 2026-12-01): continue, a quick task, unlink the next one.
    panel.querySelector('[data-op="unlink-next"]').hidden = bubble.dataset.next === undefined;
    panel.querySelector('[data-op="continue"]').hidden = view.event.kind === 'system';
    panel.querySelector('[data-op="note-open"]').hidden = !isNote(view); // a note's window: links, tags, reminder
    const linkButton = panel.querySelector('[data-op="link"]');
    linkButton.querySelector('span').textContent = view.continues ? 'Отделить' : 'Связать';
    linkButton.setAttribute('aria-label', view.continues ? 'Отделить от предыдущего' : 'Связать с предыдущим сообщением');
    layer.hidden = false;
    panel.hidden = false;
    release = backStack?.opened(close) ?? null; // the system back closes the panel
    place(bubble);
    bubble.classList.add('selected');
    panel.querySelector('button').focus({ preventScroll: true });
    navigator.vibrate?.(10);
  }

  let release = null;
  function close() {
    if (layer.hidden) return;
    release?.();
    release = null;
    layer.hidden = true;
    panel.hidden = true;
    selected?.classList.remove('selected');
    selected?.focus({ preventScroll: true });
    selected = undefined;
  }

  const bubbleOf = (target) => target.closest('.bubble');
  const isControl = (target) => target.closest('button, a, audio, input, [data-viewer]');
  let lastPointer = 'mouse';
  const selecting = () => document.body.classList.contains('selecting');
  const viewOf = (bubble) => bubble && getView(bubble.dataset.id);

  // After a long press or swipe the browser may or may not send a click, and the panel is now under the finger.
  // Swallow clicks while the finger is down and for a moment after it lifts, in the feed and on the backdrop.
  let fingerDown = false;
  const swallowNextClick = () => { suppressClick = true; if (!fingerDown) setTimeout(() => { suppressClick = false; }, 350); };
  const lift = () => { fingerDown = false; if (suppressClick) setTimeout(() => { suppressClick = false; }, 350); };
  window.addEventListener('pointerup', lift, true);
  window.addEventListener('pointercancel', lift, true);

  list.addEventListener('pointerdown', (event) => {
    suppressClick = false;
    lastPointer = event.pointerType;
    fingerDown = event.pointerType !== 'mouse';
    const bubble = bubbleOf(event.target);
    if (!bubble || event.pointerType === 'mouse' || isControl(event.target)) return;
    gesture = { x: event.clientX, y: event.clientY,
      timer: setTimeout(() => { swallowNextClick(); gesture = undefined; const view = viewOf(bubble); if (view) { navigator.vibrate?.(15); onAction('select', view); } }, LONG_PRESS_MS) };
  });
  // Moving the finger means scrolling, not a long press.
  list.addEventListener('pointermove', (event) => {
    if (gesture && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > MOVE_CANCEL_PX) { clearTimeout(gesture.timer); gesture = undefined; }
  });
  const end = () => { if (gesture) { clearTimeout(gesture.timer); gesture = undefined; } };
  list.addEventListener('pointerup', end);
  list.addEventListener('pointercancel', end);
  list.addEventListener('click', (event) => {
    if (suppressClick) { event.preventDefault(); event.stopPropagation(); return; }
    if (event.target.closest('[data-actions]')) { event.stopPropagation(); open(bubbleOf(event.target)); }
    // Choosing a message to connect the draft to (composer "Связать"): the next tap on a message picks it.
    if (document.body.classList.contains('picking')) {
      const picked = bubbleOf(event.target);
      if (picked) { event.preventDefault(); event.stopPropagation(); const view = getView(picked.dataset.id); if (view) onAction('pick', view); return; }
    }
    const topic = event.target.closest('[data-topic-open]');
    if (topic) { event.stopPropagation(); const view = getView(bubbleOf(topic).dataset.id); if (view) onAction('topic-open', view); return; }
    for (const [attribute, op] of [['data-unlink-next', 'unlink-next'], ['data-link-from', 'link-from'], ['data-chat-open', 'chat-open'], ['data-retry', 'retry'], ['data-quick-task', 'quick-task']]) {
      const control = event.target.closest(`[${attribute}]`);
      if (control) { event.stopPropagation(); const view = getView(bubbleOf(control).dataset.id); if (view) onAction(op, view); return; }
    }
    const proceed = event.target.closest('[data-continue]');
    if (proceed) { event.stopPropagation(); const view = getView(bubbleOf(proceed).dataset.id); if (view) onAction('continue', view); return; }
    const history = event.target.closest('[data-history]');
    if (history) { event.stopPropagation(); const view = getView(bubbleOf(history).dataset.id); if (view) onAction('history', view); return; }
    // A plain tap on a message: toggles it while selecting, otherwise opens the action panel.
    const bubble = bubbleOf(event.target);
    if (!bubble || isControl(event.target) || String(window.getSelection?.() ?? '')) return;
    const view = viewOf(bubble);
    if (!view) return;
    if (selecting() || event.ctrlKey || event.metaKey || event.shiftKey) { event.preventDefault(); onAction(selecting() ? 'toggle' : 'select', view); return; }
    if (bubble.dataset.systemOpen !== undefined) { onAction('system', view); return; }
    open(bubble);
  }, true);
  list.addEventListener('contextmenu', (event) => {
    const bubble = bubbleOf(event.target);
    if (!bubble) return;
    event.preventDefault();
    if (lastPointer !== 'mouse') return; // on touch a long press selects; the browser menu stays closed
    if (!selected) open(bubble);
  });
  list.addEventListener('keydown', (event) => {
    const bubble = event.target.classList?.contains('bubble') ? event.target : null;
    if (bubble && (event.key === 'ContextMenu' || event.key === 'Enter' || (event.shiftKey && event.key === 'F10'))) {
      event.preventDefault();
      open(bubble);
    }
  });

  layer.addEventListener('click', (event) => { if (event.target === layer && !suppressClick) close(); });
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      const buttons = [...panel.querySelectorAll('button')];
      const index = buttons.indexOf(document.activeElement);
      buttons[(index + (event.key === 'ArrowRight' ? 1 : buttons.length - 1)) % buttons.length].focus();
    }
  });
  for (const button of panel.querySelectorAll('[data-op]')) {
    button.addEventListener('click', () => {
      const view = selected && getView(selected.dataset.id);
      close();
      if (view) onAction(button.dataset.op, view);
    });
  }
  window.addEventListener('resize', close);
  document.querySelector('#messages').addEventListener('scroll', close, { passive: true });
  return { close };
}
