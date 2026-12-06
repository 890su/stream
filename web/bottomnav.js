// Routes narrow-screen navigation to toggleable Chat, Tasks and Notes panels and the separate day planner.

export const NAV = [
  { id: 'home', title: 'Чат', icon: '<path d="M20 14a3 3 0 0 1-3 3h-6l-5 3v-3a3 3 0 0 1-2-3V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3z"/><path d="M8 9h8m-8 4h5"/>' },
  { id: 'tasks', title: 'Задачи', icon: '<rect x="4.5" y="4.5" width="15" height="15" rx="2.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/>' },
  { id: 'plan', title: 'План', icon: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4M7.5 13h3M13.5 13h3M7.5 16.5h3"/>' },
  { id: 'notes', title: 'Заметки', icon: '<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M9 3v18M3 7h4m-4 5h4m-4 5h4m5-9h5m-5 4h5"/>' },
];

// Which section is in front: a panel opened over the centre wins, then the centre's view.
export function navActive({ mode, drawerOpen = false, drawerMode = null, planner = false }) {
  if (drawerOpen) return { conversations: 'home', tasks: 'tasks', notes: 'notes' }[drawerMode] ?? 'home';
  if (planner) return 'plan';
  if (mode === 'notes') return 'notes';
  if (mode === 'tasks' || mode === 'now') return 'tasks';
  return 'home';
}

// deps: { state() → { mode, drawerOpen, drawerMode, planner, card }, waiting() → the queue's count, go(view), openDrawer(mode),
//   closeDrawer(), openPlanner(), closePlanner(), boxMenu(anchor) — the long press on «Задачи» }
export function setupBottomNav(deps) {
  const nav = document.querySelector('#bottom-nav');
  const buttons = new Map();
  // A long press on «Задачи» (450 ms) lifts the column of boxes (boxmenu.js); the tap that ends it does nothing else.
  let held = false;
  function holdTab(button) {
    let timer = null;
    let at = null;
    const cancel = () => { clearTimeout(timer); timer = null; };
    button.addEventListener('pointerdown', (event) => {
      held = false;
      at = { x: event.clientX, y: event.clientY };
      timer = setTimeout(() => { timer = null; held = true; navigator.vibrate?.(10); deps.boxMenu(button); }, 450);
    });
    button.addEventListener('pointermove', (event) => { if (timer && (Math.abs(event.clientX - at.x) > 10 || Math.abs(event.clientY - at.y) > 10)) cancel(); });
    button.addEventListener('pointerup', cancel);
    button.addEventListener('pointercancel', cancel);
    button.addEventListener('contextmenu', (event) => { event.preventDefault(); cancel(); if (!held) { held = true; deps.boxMenu(button); } });
  }
  for (const item of NAV) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'nav-item';
    button.dataset.nav = item.id;
    button.innerHTML = `<span class="nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true">${item.icon}</svg><span class="nav-badge" hidden></span></span><span class="nav-label">${item.title}</span>`;
    button.onclick = () => { if (held) { held = false; return; } pick(item.id); };
    if (item.id === 'tasks' && deps.boxMenu) holdTab(button);
    nav.append(button);
    buttons.set(item.id, button);
  }

  // A panel closes through the history (the system back stays in step): the next step waits for that back to land,
  // or a new panel's entry would be the one popped.
  const settled = () => new Promise((resolve) => {
    const done = () => { window.removeEventListener('popstate', done); clearTimeout(timer); resolve(); };
    const timer = setTimeout(done, 350);
    window.addEventListener('popstate', done);
  });

  async function pick(id) {
    const state = deps.state();
    const active = navActive(state);
    if (id === 'plan' && active === 'plan') return;
    if (id === 'plan' && state.drawerOpen) { deps.closeDrawer(); await settled(); }
    if (id !== 'plan' && state.planner) { deps.closePlanner(); await settled(); }
    if (id !== 'plan') deps.pressDrawer(id === 'home' ? 'conversations' : id, active === 'home' ? 'conversations' : active);
    if (id === 'plan') deps.openPlanner();
    update();
    deps.onChange?.(); // switching an open panel changes its top-bar title too
  }

  function update() {
    const state = deps.state();
    const active = navActive(state);
    for (const [id, button] of buttons) {
      const on = id === active;
      button.classList.toggle('on', on);
      if (on) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    }
    const waiting = deps.waiting();
    const badge = buttons.get('home').querySelector('.nav-badge');
    badge.hidden = !waiting;
    badge.textContent = waiting > 99 ? '99+' : String(waiting || '');
    document.body.classList.toggle('panel-screen', active === 'plan');
    // «+» (plusmenu.js) stands over the sections, not over a side panel that is not one: the task filters, a card.
    document.body.classList.toggle('plus-covered', Boolean(state.card || state.drawerOpen));
    // «План» as a section is named by the top bar; over a conversation or a task card the panel keeps its head and ×.
    const covered = document.body.classList.contains('in-chat') || document.querySelector('#task-screen:not([hidden])');
    document.body.classList.toggle('plan-screen', active === 'plan' && !covered);
  }

  // The panel that fills the screen and has no head of its own — the top bar names it (viewswitch.js).
  function section() {
    const state = deps.state();
    if (state.drawerOpen) return state.drawerMode;
    return document.body.classList.contains('plan-screen') ? 'plan' : null;
  }

  return { update, section };
}
