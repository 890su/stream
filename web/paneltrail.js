// The way into the right panel of a computer (owner, 2026-12-24, docs/plans/2026-12-24-desktop-task-tabs-prototype): a person opened
// from a task, a task from that person and so on — each step keeps where it came from. ← in the panel's head, Alt+← and the mouse's
// «back» button go back one step, a step of the line under the head — straight to it. A new choice on the left or in the list starts
// over (details.js). `backTo` is pure, tested in node.
import { icon } from './icons.js';

// Back to the step at `index`: { step, trail } — what to show and the way left before it.
export const backTo = (trail, index = trail.length - 1) => (index < 0 || index >= trail.length ? null : { step: trail[index], trail: trail.slice(0, index) });

const element = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };

// ← before the panel's heading and the line of steps under its head. `draw(labels)` — the names of the steps behind, none — hidden.
export function setupTrailHead(panel, { onBack }) {
  const head = panel.querySelector('.drawer-head');
  const back = element('button', 'icon-button details-back');
  back.type = 'button';
  back.title = 'Назад (Alt+←)';
  back.setAttribute('aria-label', 'Назад');
  back.append(icon('back', 'ui-icon'));
  back.hidden = true;
  back.onclick = () => onBack();
  head.prepend(back);
  const line = element('nav', 'details-trail');
  line.setAttribute('aria-label', 'Откуда пришли');
  line.hidden = true;
  head.after(line);
  return {
    draw(labels) {
      back.hidden = !labels.length;
      line.hidden = !labels.length;
      line.replaceChildren(...labels.flatMap((label, index) => {
        const step = element('button', 'details-trail-step', label.length > 32 ? `${label.slice(0, 31)}…` : label);
        step.type = 'button';
        step.title = label;
        step.onclick = () => onBack(index);
        return index ? [element('span', 'details-trail-sep', '›'), step] : [step];
      }));
    },
  };
}

// Alt+← and the mouse's own «back» button, while there is a way back (`active()`).
export function bindBackKeys({ active, back }) {
  document.addEventListener('keydown', (event) => {
    if (!event.altKey || event.key !== 'ArrowLeft' || !active()) return;
    if (event.target.closest?.('input, textarea, [contenteditable="true"]')) return;
    event.preventDefault();
    back();
  });
  // The browser goes back on its own on the button's release: taken here first.
  for (const type of ['mousedown', 'mouseup']) {
    document.addEventListener(type, (event) => {
      if (event.button !== 3 || !active()) return;
      event.preventDefault();
      if (type === 'mouseup') back();
    });
  }
}
