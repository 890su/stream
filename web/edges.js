// Where the fixed layers end (owner, 2026-12-01: «иногда при входе в беседу или в задачу строки ввода не видно»).
// The task card, the left panel and the right panel are fixed between the top bar and the composer, through
// --drawer-top and --drawer-bottom. Measured once on opening they went stale: the on-screen keyboard (it overlays the
// page, app.js, and only pads the body — no resize event), the bottom navigation going away, a row added over the
// input — each moves the composer, and the card stayed where it was, over the input. Now the edges follow every
// change of those boxes.

const edges = () => {
  const top = document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0;
  // The input hidden (a card's tab that writes nothing, owner 2026-12-19): the layers end at the bottom bar, else the screen's end.
  const shown = (node) => node && node.getClientRects().length > 0;
  const area = document.querySelector('.composer-area');
  const nav = document.querySelector('#bottom-nav');
  const edge = shown(area) ? area : shown(nav) ? nav : null;
  const bottom = edge ? window.innerHeight - edge.getBoundingClientRect().top : 0;
  const centre = document.querySelector('#messages')?.getBoundingClientRect(); // «+» keeps to the centre column (plusmenu.js)
  const right = centre?.width ? window.innerWidth - centre.right : 0;
  return { top: Math.max(0, Math.round(top)), bottom: Math.max(0, Math.round(bottom)), right: Math.max(0, Math.round(right)) };
};

let last = '';
export function placeEdges() {
  const { top, bottom, right } = edges();
  const now = `${top}|${bottom}|${right}`;
  if (now === last) return;
  last = now;
  document.documentElement.style.setProperty('--drawer-top', `${top}px`);
  document.documentElement.style.setProperty('--drawer-bottom', `${bottom}px`);
  document.documentElement.style.setProperty('--center-right', `${right}px`);
}

// Once at start: the boxes whose size moves the composer or the top bar, the window, the keyboard.
export function watchEdges() {
  const observer = new ResizeObserver(() => placeEdges());
  for (const selector of ['body', '.topbar', '#chat-bar', '.composer-area', '#bottom-nav']) {
    const node = document.querySelector(selector);
    if (node) observer.observe(node);
  }
  window.addEventListener('resize', placeEdges);
  window.visualViewport?.addEventListener('resize', placeEdges);
  navigator.virtualKeyboard?.addEventListener?.('geometrychange', placeEdges);
  document.body.addEventListener('transitionend', placeEdges); // the body's keyboard padding slides (styles.css)
  document.addEventListener('focusin', () => requestAnimationFrame(placeEdges)); // the navigation hides while typing
  document.addEventListener('focusout', () => requestAnimationFrame(placeEdges));
  placeEdges();
}
