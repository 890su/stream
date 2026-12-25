// The features of a person of the tasks app on this device (design docs/plans/2026-12-25-tasks-app-manager-design.md): the owner's set (/api/me)
// less what they switched off (their journal, the view `when:app`), kept in the browser too, so the app starts as it was left. The sections are
// drawn once, so a change reloads the app. «Возможности» in the person's settings switches them; nothing here for Stream.
import { setPersonFeatures, personChange, grantedFeatures, FEATURE_TITLES } from './features.js';
import { callApi } from './join.js';
import { makeViewChange } from './shared.js';
import { APP_VIEW } from './listviews.js';

const KEY = 'stream.personFeatures';
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } };
let known = { granted: null, off: [] };

// At start: what this device knew last time.
export function startPersonFeatures() {
  known = { granted: null, off: [], ...(saved() ?? {}) };
  setPersonFeatures(known);
}

// Whether the owner's set or what the person switched off differs from what the app started with; if so it is kept and the app reloads.
// A reload only when what the app shows would change, and only once it is kept: a browser that keeps nothing would reload at every start.
export function reconcile(next) {
  const { merged, changed } = personChange(known, next);
  if (JSON.stringify(merged) === JSON.stringify(known)) return false;
  known = merged;
  let kept = true;
  try { localStorage.setItem(KEY, JSON.stringify(known)); } catch { kept = false; }
  if (!changed) return false;
  if (!kept) { setPersonFeatures(known); return false; } // shown at the next start, from the server and the journal again
  location.reload();
  return true;
}

// The owner's set, once the person is in.
export async function fetchGranted() {
  try { reconcile({ granted: (await callApi('/api/me')).features ?? null }); } catch { /* offline: the device's set stands */ }
}

// «Возможности» in the person's settings: what the owner gave, each switched on or off; a change is a view of the app in the journal.
export function featuresBlock({ off, queue, notify }) {
  const box = document.createElement('div');
  box.className = 'features-block';
  const head = document.createElement('h4');
  head.className = 'account-title';
  head.textContent = 'Возможности';
  box.append(head);
  for (const name of grantedFeatures()) {
    const label = document.createElement('label');
    label.className = 'feature-row';
    const input = Object.assign(document.createElement('input'), { type: 'checkbox', checked: !off.includes(name) });
    input.onchange = async () => {
      const next = input.checked ? off.filter((item) => item !== name) : [...new Set([...off, name])];
      try { await queue(makeViewChange(APP_VIEW, { features_off: next })); reconcile({ off: next }); } catch (error) { input.checked = !input.checked; notify(error.message); }
    };
    label.append(input, document.createTextNode(` ${FEATURE_TITLES[name]}`));
    box.append(label);
  }
  if (!grantedFeatures().length) box.append(Object.assign(document.createElement('p'), { className: 'hint', textContent: 'Тот, кто вас пригласил, пока ничего не включил' }));
  return box;
}
