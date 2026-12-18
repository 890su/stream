// The agent desktop's screen in the Viber card of the System screen (owner, 2026-12-18; src/server/viberscreen.ts):
// after a new phone Viber on the desktop asks for its QR again — the owner opens the screen here on a computer and
// scans it with the phone. A tap on the picture is a click on the desktop (a dialog's button). While it is shown the
// desktop sends a fresh picture every few seconds; closed, it stops on its own within minutes.
const REFRESH_MS = 3000;
export const SCREEN = { width: 1280, height: 800 };

// A tap on the shown picture → the desktop's pixel (the picture is scaled to the card).
export function screenPoint(offsetX, offsetY, shownWidth, shownHeight) {
  const clamp = (value, max) => Math.min(max - 1, Math.max(0, Math.round(value)));
  return { x: clamp(offsetX * SCREEN.width / shownWidth, SCREEN.width), y: clamp(offsetY * SCREEN.height / shownHeight, SCREEN.height) };
}

// The block: «Показать экран Viber» and, opened, the picture with its age. `state` keeps it open across redraws;
// `timers` and `urls` are the System screen's, cleared when it redraws or closes.
export function viberScreenBlock({ token, notify, timers, urls, state, isOpen, help }) {
  const box = document.createElement('div');
  box.className = 'system-screen';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'chip suggest';
  const image = document.createElement('img');
  image.alt = 'Экран Viber на сервере';
  image.hidden = true;
  const note = document.createElement('div');
  note.className = 'system-detail';
  const tip = document.createElement('div');
  tip.className = 'system-detail';
  tip.textContent = help;
  const full = document.createElement('button');
  full.type = 'button';
  full.className = 'chip suggest';
  full.textContent = 'На весь экран';
  // Large: the picture over the whole window — a QR big enough for the phone's camera; it stays clickable.
  // A tap on the dark edge, «Обычный размер» or Esc returns it to the card.
  const view = document.createElement('div');
  view.className = 'system-screen-view';
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'chip suggest system-screen-back';
  back.textContent = 'Обычный размер';
  view.append(image, back);
  const large = (on) => {
    view.classList.toggle('large', on);
    if (on) document.addEventListener('keydown', escape, true);
    else document.removeEventListener('keydown', escape, true);
  };
  function escape(event) { if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); large(false); } }
  full.onclick = () => large(true);
  back.onclick = () => large(false);
  view.onclick = (event) => { if (event.target === view) large(false); };
  const buttons = document.createElement('div');
  buttons.className = 'chips';
  buttons.append(toggle, full);
  box.append(buttons, tip, view, note);

  const load = async () => {
    try {
      const response = await fetch('/api/viber/screen', { headers: { Authorization: `Bearer ${await token()}` }, cache: 'no-store' });
      if (!response.ok) { note.textContent = response.status === 404 ? 'Снимок готовится — несколько секунд…' : 'Экран недоступен'; return; }
      const at = response.headers.get('X-Shot-At');
      const url = URL.createObjectURL(await response.blob());
      const old = image.src;
      image.src = url;
      image.hidden = false;
      urls.add(url);
      if (old) { URL.revokeObjectURL(old); urls.delete(old); }
      const age = at ? Math.max(0, Math.round((Date.now() - Date.parse(at)) / 1000)) : null;
      note.textContent = age === null ? '' : age < 15 ? 'Снимок свежий' : `Снимок ${age} с назад — стол не отвечает?`;
    } catch { note.textContent = 'Нет связи с сервером'; }
  };
  image.onclick = async (event) => {
    const point = screenPoint(event.offsetX, event.offsetY, image.clientWidth, image.clientHeight);
    try {
      const response = await fetch('/api/viber/screen/click', { method: 'POST', headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(point) });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error?.replace(/^\d{3} /, '') ?? 'Нажатие не принято');
      notify('Нажато — снимок обновится через пару секунд');
    } catch (error) { notify(error.message); }
  };
  let timer = null;
  const show = (open) => {
    state.open = open;
    if (timer) { clearInterval(timer); timers.delete(timer); timer = null; }
    toggle.textContent = open ? 'Скрыть экран' : 'Показать экран Viber';
    tip.hidden = !open;
    full.hidden = !open;
    if (!open) { large(false); image.hidden = true; note.textContent = ''; return; }
    void load();
    timer = setInterval(() => { if (isOpen()) void load(); else clearInterval(timer); }, REFRESH_MS);
    timers.add(timer);
  };
  toggle.onclick = () => show(!state.open);
  show(state.open);
  return box;
}
