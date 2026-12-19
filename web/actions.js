// Message actions from tap, right click or long press in chats. Elsewhere holding starts bulk selection.
import { settled } from './plusmenu.js';
import { backStack } from './backclose.js';
import { isNote } from './notes.js';

const LONG_PRESS_MS = 450;
const MOVE_CANCEL_PX = 10;
const GAP_PX = 8;

// A message of a chat with people (Telegram, a reply sent there, a call or an SMS), not an own note.
export const inChat = (view) => Boolean(view.event.payload?.data?.telegram || view.event.payload?.data?.viber || view.event.payload?.data?.whatsapp
  || view.event.payload?.data?.outbound || view.event.kind === 'call' || view.event.kind === 'sms');

// The shared message menu; bulk linking and archiving are independent of these commands.
export function messageActionOps(view, { hasNext = false, chat = false } = {}) {
  const data = view.event.payload?.data ?? {};
  const external = data.telegram ?? data.viber ?? data.whatsapp;
  const editable = !['call', 'sms'].includes(view.event.kind) && !(external && view.event.author !== 'me') && !data.outbound;
  return ['reply', ...(editable ? ['edit'] : []), ...(view.event.kind !== 'system' ? ['forward'] : []),
    ...(isNote(view) ? ['note-open'] : []), 'quick-task', 'copy', ...(hasNext ? ['unlink-next'] : []), ...(chat ? ['select'] : []), 'delete'];
}

// `textSelect` — a second long press on the message whose menu is open selects its text (textselect.js).
export function setupActions({ list, getView, onAction, textSelect = null }) {
  const layer = document.querySelector('#action-layer');
  const panel = document.querySelector('#action-panel');
  let selected; // the bubble the panel belongs to
  let gesture; // { x, y, timer } of a possible long press
  let suppressClick = false;

  function place(bubble) {
    const box = bubble.getBoundingClientRect();
    const region = (bubble.closest('.details-panel, .task-screen, #messages') ?? document.body).getBoundingClientRect();
    const left = Math.max(GAP_PX, region.left + GAP_PX);
    const right = Math.min(window.innerWidth - GAP_PX, region.right - GAP_PX);
    panel.style.maxWidth = `${Math.max(1, right - left)}px`;
    const height = panel.offsetHeight;
    const width = panel.offsetWidth;
    const top = document.querySelector('.topbar').getBoundingClientRect().bottom + GAP_PX;
    const bottom = document.querySelector('.composer-area').getBoundingClientRect().top - GAP_PX;
    let y = box.top - height - GAP_PX;
    if (y < top) y = Math.min(box.bottom + GAP_PX, bottom - height);
    const x = Math.max(left, Math.min(box.right - width, right - width));
    panel.style.transform = `translate(${Math.round(x)}px, ${Math.round(Math.max(top, y))}px)`;
  }

  const inThread = (bubble) => Boolean(bubble.closest('.card-talk[role="region"], .in-chat #messages'));

  function open(bubble) {
    const view = getView(bubble.dataset.id);
    if (!view) return;
    close();
    selected = bubble;
    const ops = new Set(messageActionOps(view, { hasNext: bubble.dataset.next !== undefined, chat: inThread(bubble) }));
    panel.classList.toggle('chat-actions', ops.has('select'));
    for (const button of panel.querySelectorAll('[data-op]')) button.hidden = !ops.has(button.dataset.op);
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

  const bubbleOf = (target) => target.closest('.bubble, .note-card');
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
    if (!bubble || event.pointerType === 'mouse') return;
    if (textSelect?.active(bubble)) return; // the phone's own selection moves now
    // Touch hit testing can target the sender button even on the first text line.
    if (isControl(event.target) && !(inThread(bubble) && event.target.closest('[data-chat-open]'))) return;
    const [x, y] = [event.clientX, event.clientY];
    gesture = { x, y,
      timer: setTimeout(() => {
        gesture = undefined;
        if (!bubble.isConnected) return;
        swallowNextClick();
        if (textSelect && selected === bubble) { close(); textSelect.begin(bubble, x, y); return; }
        if (inThread(bubble) && !selecting()) { open(bubble); return; }
        const view = viewOf(bubble);
        if (view) { navigator.vibrate?.(15); onAction(selecting() ? 'toggle' : 'select', view); }
      }, LONG_PRESS_MS) };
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
    if (textSelect?.active(bubbleOf(event.target))) return; // a tap in the text being selected
    if (selecting() && event.target.closest('[data-chat-open]')) {
      const target = viewOf(bubbleOf(event.target));
      if (target) { event.preventDefault(); event.stopPropagation(); onAction('toggle', target); return; }
    }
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
    if (bubble.matches('.note-card')) { onAction('note-open', view); return; }
    if (bubble.dataset.systemOpen !== undefined) { onAction('system', view); return; }
    open(bubble);
  }, true);
  list.addEventListener('contextmenu', (event) => {
    const bubble = bubbleOf(event.target);
    if (!bubble || textSelect?.active(bubble)) return; // the phone's own selection menu may come
    event.preventDefault();
    if (lastPointer !== 'mouse') return; // touch uses the hold timer
    if (selected !== bubble) open(bubble);
  });
  list.addEventListener('keydown', (event) => {
    const bubble = event.target.matches?.('.bubble, .note-card') ? event.target : null;
    if (bubble?.matches('.note-card') && ['Enter', ' '].includes(event.key)) {
      event.preventDefault();
      bubble.click();
      return;
    }
    if (bubble && (event.key === 'ContextMenu' || event.key === 'Enter' || (event.shiftKey && event.key === 'F10'))) {
      event.preventDefault();
      open(bubble);
    }
  });

  layer.addEventListener('click', (event) => { if (event.target === layer && !suppressClick) close(); });
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      const buttons = [...panel.querySelectorAll('button')].filter((button) => !button.hidden && !button.disabled);
      const index = buttons.indexOf(document.activeElement);
      buttons[(index + (event.key === 'ArrowRight' ? 1 : buttons.length - 1)) % buttons.length].focus();
    }
  });
  for (const button of panel.querySelectorAll('[data-op]')) {
    button.addEventListener('click', async () => {
      const view = selected && getView(selected.dataset.id);
      // Do not push selection's history entry until the menu's own back has landed.
      const wait = button.dataset.op === 'select' && history.state?.overlay ? settled() : null;
      close();
      if (wait) await wait;
      if (view) onAction(button.dataset.op, view);
    });
  }
  window.addEventListener('resize', close);
  document.querySelector('#messages').addEventListener('scroll', close, { passive: true });
  return { close };
}
