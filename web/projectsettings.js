// The settings of the open project (owner, 2026-12-24, mock-up docs/plans/2026-12-24-project-head-prototype): ✎ of the top bar opens
// them in the right column on a computer (free beside the board), over the whole screen on a phone. They follow the project: a
// change redraws them, another list or another mode closes them. The fields themselves — projectview.js (`projectEditNodes`).
import { projectEditNodes } from './projectview.js';
import { backStack } from './backclose.js';
import { icon } from './icons.js';

let panel = null; // { node, body, id, key, release }

const keyOf = (project, actions) => JSON.stringify([project, (actions.projects?.() ?? []).map((item) => [item.id, item.title, item.parent, item.status])]);

export const settingsOpenFor = () => panel?.id ?? null;

export function closeProjectSettings() {
  if (!panel) return;
  const { node, release } = panel;
  panel = null;
  node.remove();
  document.removeEventListener('keydown', onKey);
  release?.();
  onToggle?.();
}

function onKey(event) {
  if (event.key !== 'Escape' || !panel || event.defaultPrevented) return;
  if (document.querySelector('.recipient-sheet-layer, .pop-menu')) return; // a window above closes first
  if (event.target?.closest?.('.project-form')) return; // a form's own Esc closes the form
  closeProjectSettings();
}

let onToggle = null; // the top bar again (its ✎ shows pressed)

function draw(project, actions) {
  panel.body.replaceChildren();
  projectEditNodes(project, actions, panel.body);
  panel.key = keyOf(project, actions);
}

// `then` — 'subproject': the form of a new subproject opens at once (the title's menu, projecthead.js).
export function openProjectSettings(project, actions, { then = null, changed = null } = {}) {
  if (changed) onToggle = changed;
  if (!panel) {
    const node = document.createElement('aside');
    node.className = 'project-settings';
    node.setAttribute('role', 'dialog');
    node.setAttribute('aria-label', 'Настройки проекта');
    const head = document.createElement('div');
    head.className = 'project-settings-head';
    const title = document.createElement('h2');
    title.textContent = 'Настройки проекта';
    const close = Object.assign(document.createElement('button'), { type: 'button', className: 'icon-button', title: 'Закрыть' });
    close.setAttribute('aria-label', 'Закрыть настройки проекта');
    close.append(icon('cross'));
    close.onclick = closeProjectSettings;
    head.append(title, close);
    const body = document.createElement('div');
    body.className = 'project-settings-body';
    node.append(head, body);
    document.body.append(node);
    document.addEventListener('keydown', onKey);
    panel = { node, body, id: project.id, key: '', release: null };
    panel.release = backStack?.opened(() => { if (panel) panel.release = null; closeProjectSettings(); }) ?? null;
  }
  panel.id = project.id;
  // A computer keeps the top bar above it (its ✎ and the views stay at hand); a phone gives it the whole screen.
  const bar = document.querySelector('.topbar');
  panel.node.style.top = bar && matchMedia('(min-width: 700px)').matches ? `${Math.max(0, bar.getBoundingClientRect().bottom)}px` : '';
  draw(project, actions);
  if (then === 'subproject') {
    const sub = panel.body.querySelector('.project-sub');
    sub?.querySelector('.link-button')?.click();
    sub?.scrollIntoView({ block: 'nearest' });
  }
  onToggle?.();
}

export function toggleProjectSettings(project, actions, changed) {
  if (panel?.id === project.id) closeProjectSettings(); else openProjectSettings(project, actions, { changed });
}

// Every render of the feed: the open project's settings follow it; no project (another list, another mode) — they close.
export function syncProjectSettings(project, actions) {
  if (!panel) return;
  if (!project || project.id !== panel.id || !actions) { closeProjectSettings(); return; }
  if (keyOf(project, actions) !== panel.key) draw(project, actions);
}
