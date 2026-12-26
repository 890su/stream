// The short message at the bottom of the screen (app.js hands `notify` to every module): words and up to two buttons;
// a lone «Вернуть» or «Отменить» is the round button with a ring that runs out in three seconds (owner, 2026-12-24).
import { reveal, conceal } from './motion.js';
import { overWindows } from './toasthost.js';

const $ = (selector) => document.querySelector(selector);
const notice = $('#notice');
let noticeTimer;

const UNDO_MS = 3000;
const UNDO_LABELS = new Set(['Вернуть', 'Отменить']);
const undoButton = $('#undo-float');
let undoTimer;
function offerUndo(message, action) {
  conceal(notice);
  undoButton.setAttribute('aria-label', `${action.label}: ${message}`);
  undoButton.onclick = () => { clearTimeout(undoTimer); conceal(undoButton); action.run(); };
  undoButton.classList.remove('counting');
  overWindows(undoButton);
  reveal(undoButton);
  void undoButton.offsetWidth; // the ring starts over
  undoButton.classList.add('counting');
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => conceal(undoButton), UNDO_MS);
}

// A short message at the bottom; `action` adds one button, e.g. undo.
export function notify(message, action) {
  const only = [action ?? []].flat();
  if (only.length === 1 && UNDO_LABELS.has(only[0].label)) { offerUndo(message, only[0]); return; }
  notice.querySelector('#notice-text').textContent = message;
  // `action` — one, or two: what to do about it and «Вернуть».
  const actions = [action ?? []].flat();
  ['#notice-action', '#notice-action-2'].forEach((id, index) => {
    const button = notice.querySelector(id);
    button.hidden = !actions[index];
    if (!actions[index]) return;
    button.textContent = actions[index].label;
    button.onclick = () => { conceal(notice); actions[index].run(); };
  });
  overWindows(notice); // over an open window, or it is drawn under it
  reveal(notice);
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => conceal(notice), action ? 6000 : 4500);
}
