// Sends authenticated workspace requests and retains pending command bodies across reloads.
import { getSetting, setSetting } from './db.js';

export async function requestApi(path, body) {
  const response = await fetch(path, { method: body ? 'POST' : 'GET', cache: 'no-store',
    headers: { Authorization: `Bearer ${await getSetting('ownerToken')}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}) });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(answer.error || 'Сервер не подтвердил действие'), { status: response.status });
  return answer;
}
export async function sendCommand(task, action, params = {}) {
  const key = `request-pending-${task}`;
  let pending = await getSetting(key);
  if (pending && (pending.action !== action || JSON.stringify(pending.params) !== JSON.stringify(params))) {
    try { await requestApi(`/api/tasks/${task}/actions`, pending); }
    catch (error) { if (!error.status || error.status >= 500) throw new Error('Предыдущее действие ещё не подтверждено. Повторите через несколько секунд.'); }
    await setSetting(key, null);
    pending = null;
  }
  if (!pending) {
    const state = await requestApi(`/api/tasks/${task}/actions`);
    if (!state.actions.some((item) => item.id === action)) throw new Error(state.unavailable || 'Действие уже недоступно. Обновите заявку.');
    pending = { id: crypto.randomUUID(), action, expected_version: state.version, params };
    await setSetting(key, pending);
  }
  try {
    const result = await requestApi(`/api/tasks/${task}/actions`, pending);
    await setSetting(key, null);
    return result;
  } catch (error) {
    if (error.status >= 400 && error.status < 500) await setSetting(key, null);
    throw error;
  }
}
export function requestSection(task, now = Date.now()) {
  if (['done', 'cancelled', 'deleted'].includes(task.remote?.status) || ['done', 'cancelled'].includes(task.status)) return 4;
  if (task.remote?.status === 'open' || task.status === 'inbox' || task.given?.state === 'offered') return 0;
  if (task.remote?.status === 'accepted') return 1;
  if (task.execution?.mode === 'waiting' || task.status === 'waiting') return 3;
  if (task.execution?.mode === 'scheduled' && Date.parse(task.execution.until) > now) return 2;
  if (task.start?.date && Date.parse(task.start.date + 'T' + (task.start.time || '00:00')) > now) return 2;
  return 1;
}
export function requestTime(remote, now = Date.now()) {
  if (remote?.field) return 'Выезд';
  const seconds = Math.floor(((remote?.elapsed_ms || 0) + (remote?.running_since ? Math.max(0, now - Date.parse(remote.running_since)) : 0)) / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map((n) => String(n).padStart(2, '0')).join(':');
}
export function requestTiming(task) {
  if (task.remote) return task.remote;
  let elapsed_ms = 0, running_since = null;
  for (const entry of task.history || []) {
    const status = entry.change?.status;
    if (!status) continue;
    if (status === 'doing' && !running_since) running_since = entry.ts;
    if (status !== 'doing' && running_since) { elapsed_ms += Math.max(0, Date.parse(entry.ts) - Date.parse(running_since)); running_since = null; }
  }
  return { elapsed_ms, running_since };
}
