// The side columns' widths on a wide screen (owner, 2026-12-15, as in Telegram): drag the inner edge of the left panel
// or of the right one; a double click — the usual width again; the arrow keys move a focused edge by 16 px. Kept in
// this browser (`stream.panelWidths`), set as --left-w / --right-w on <html> (wide.css). `clampWidths` is pure.

export const LIMITS = { left: [220, 520], right: [320, 760] };
const CENTRE_MIN = 420;
const KEY = 'stream.panelWidths';

// Widths within their limits, and the centre keeps at least CENTRE_MIN of the window.
export function clampWidths({ left, right }, windowWidth) {
  const fit = (value, [min, max]) => (value == null ? null : Math.round(Math.min(max, Math.max(min, value))));
  let l = fit(left, LIMITS.left);
  let r = fit(right, LIMITS.right);
  const room = windowWidth - CENTRE_MIN;
  if (l != null && r != null && l + r > room) r = Math.max(LIMITS.right[0], room - l);
  if (l != null && r == null && l > room - 400) l = Math.max(LIMITS.left[0], room - 400);
  if (r != null && l == null && r > room - 300) r = Math.max(LIMITS.right[0], room - 300);
  return { left: l, right: r };
}

function read() { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; } }
function save(widths) { try { localStorage.setItem(KEY, JSON.stringify(widths)); } catch { /* private mode: for this visit */ } }

export function setupPanelSize({ wide = () => window.innerWidth >= 1100 } = {}) {
  const root = document.documentElement;
  let widths = read();
  const apply = () => {
    const shown = clampWidths(widths, window.innerWidth);
    for (const side of ['left', 'right']) {
      if (shown[side] == null) root.style.removeProperty(`--${side}-w`);
      else root.style.setProperty(`--${side}-w`, shown[side] + 'px');
    }
  };
  const current = (side) => document.querySelector(side === 'left' ? '#drawer' : '#details')?.getBoundingClientRect().width ?? 0;

  for (const side of ['left', 'right']) {
    const handle = document.createElement('div');
    handle.className = `panel-resizer ${side}`;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('aria-label', side === 'left' ? 'Ширина левой панели' : 'Ширина правой панели');
    handle.title = 'Потяните, чтобы изменить ширину. Двойной щелчок — обычная ширина';
    handle.tabIndex = 0;
    const set = (value) => { widths = { ...widths, [side]: value }; apply(); };
    handle.addEventListener('pointerdown', (event) => {
      if (!wide() || event.button !== 0) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      handle.classList.add('dragging');
      document.body.classList.add('resizing');
      const move = (e) => set(side === 'left' ? e.clientX : window.innerWidth - e.clientX);
      const up = () => {
        handle.removeEventListener('pointermove', move);
        handle.classList.remove('dragging');
        document.body.classList.remove('resizing');
        widths = clampWidths(widths, window.innerWidth);
        save(widths);
        window.dispatchEvent(new Event('resize')); // what measures itself (the board, the calendar) measures again
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up, { once: true });
      handle.addEventListener('pointercancel', up, { once: true });
    });
    handle.addEventListener('dblclick', () => { widths = { ...widths, [side]: null }; apply(); save(widths); });
    handle.addEventListener('keydown', (event) => {
      const step = event.key === 'ArrowLeft' ? -16 : event.key === 'ArrowRight' ? 16 : 0;
      if (!step) return;
      event.preventDefault();
      set(current(side) + (side === 'left' ? step : -step));
      save(widths);
    });
    document.body.append(handle);
  }
  apply();
  window.addEventListener('resize', apply);
}
