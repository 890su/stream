// Google Tasks on the System screen (docs/plans/2026-12-31-google-tasks-design.md): what the connector does now and what
// the owner must do — link Google again for the tasks, or turn on the Tasks API in Google Cloud — and a switch per list
// (each read list is a project, «Мои задачи» the tasks without one). `tasksNote` is pure (tested in node).
import { element, button } from './dom.js';

// The line about the state: { text, action } — action 'connect' when Google must be linked again.
export function tasksNote(tasks) {
  if (!tasks || tasks.state === 'off') return null;
  if (tasks.state === 'no_grant') return { text: 'Google Задачи: нет доступа. Подключите Google ещё раз и разрешите задачи — старый вход их не включал.', action: 'connect' };
  if (tasks.state === 'api_off') return { text: 'Google Задачи выключены в вашем проекте Google Cloud: включите Google Tasks API (deploy/GOOGLE.md, шаг 2), через минуту заработает.', action: null };
  if (tasks.state === 'error') return { text: 'Google Задачи: ошибка чтения, повторю через минуту.', action: null };
  return { text: `Google Задачи · ${tasks.account}: каждый список — проект, «${tasks.lists.find((list) => list.main)?.title ?? 'Мои задачи'}» — задачи без проекта. Задачи со временем — в календаре «Stream».`, action: null };
}

// The block's nodes; `tasks` — /api/calendar's `tasks`.
export function tasksBox(tasks, { call, notify }) {
  const note = tasksNote(tasks);
  if (!note) return [];
  const nodes = [element('p', 'picker-section', 'Google Задачи'), element('p', 'system-detail', note.text)];
  if (note.action === 'connect') nodes.push(button('link-button system-google-connect', 'Разрешить Google Задачи', async () => {
    try { const { url } = await call('/api/google/connect'); location.href = url; } catch (error) { notify(error.message); }
  }));
  if (tasks.state !== 'ok') return nodes;
  for (const list of tasks.lists) {
    const label = element('label', 'system-row system-calendar');
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: list.on });
    box.onchange = async () => {
      try { await call('/api/google/tasklists', { method: 'POST', body: JSON.stringify({ id: list.id, on: box.checked }) }); } catch (error) { box.checked = !box.checked; notify(error.message); }
    };
    label.append(box, element('span', '', list.title), element('span', 'state', list.main ? 'без проекта' : 'проект'));
    nodes.push(label);
  }
  return nodes;
}
