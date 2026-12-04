// Handles plus/send presses, suppresses the release after a long press, and asks for a future send time.
import { popup } from './plusmenu.js';
export function setupSendControl({ button, config, send, menu, hasDraft }) {
  let timer = null; let held = false; let start = null;
  const cancel = () => { clearTimeout(timer); timer = null; };
  button.addEventListener('pointerdown', (event) => {
    if (event.button > 0) return; held = false; start = { x: event.clientX, y: event.clientY };
    timer = setTimeout(() => { held = true; menu(); }, config.hold_ms);
  });
  button.addEventListener('pointermove', (event) => { if (start && (Math.abs(event.clientX - start.x) > 10 || Math.abs(event.clientY - start.y) > 10)) cancel(); });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(type, cancel);
  button.addEventListener('contextmenu', (event) => { event.preventDefault(); cancel(); if (!held) { held = true; menu(); } });
  button.addEventListener('click', () => { if (held) { held = false; return; } if (hasDraft()) send(); else menu(); });
}

export function askSendTime({ onPick, notify }) {
  const dialog = document.createElement('dialog'); dialog.className = 'sheet scheduled-send'; dialog.setAttribute('aria-label', 'Отложенная отправка');
  const form = document.createElement('form'); form.className = 'sheet-body';
  const heading = document.createElement('h2'); heading.textContent = 'Отправить позже';
  const input = document.createElement('input'); input.type = 'datetime-local'; input.required = true; input.className = 'details-input'; input.setAttribute('aria-label', 'Дата и время отправки');
  const local = (at) => new Date(+at - at.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  input.min = local(new Date());
  const submit = document.createElement('button'); submit.type = 'submit'; submit.className = 'link-button'; submit.textContent = 'Запланировать';
  const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'link-button'; cancel.textContent = 'Отмена';
  const window_ = popup(dialog); cancel.onclick = () => window_.close();
  form.onsubmit = async (event) => { event.preventDefault(); const at = new Date(input.value);
    if (!Number.isFinite(+at) || +at <= Date.now()) { notify('Выберите будущее время'); return; }
    await window_.close(); await onPick(at.toISOString());
  };
  dialog.addEventListener('close', () => setTimeout(() => dialog.remove(), 0));
  form.append(heading, input, cancel, submit); dialog.append(form); document.body.append(dialog); window_.show(); input.focus();
}
