// What the app hands the closing report and the cancel reason (CONCEPT.md §2.9, 2026-12-06): the AI's reading
// (`POST /api/tasks/report/read`), saving through the composer's queue, the next task, and the hooks taskbar.js calls
// (reportsheet.js `taskReports`): a task closed from its open card offers the report, «Отменить» asks the reason.
import { openReportSheet, taskReports } from './reportsheet.js';
import { openCancelSheet, cancelChange } from './cancelsheet.js';
import { makeTaskChange } from './shared.js';
import { getSetting } from './db.js';
import { reportFromWorks } from './works.js';
import { has } from './features.js';

// deps: { config, queue(entry) → Promise, notify(text, action?), quick (taskquick.js), workTypes() — the types of work lines, openTask(id), openTaskId() — the
// task open in a card or null, offer(task) — the card's «Написать отчёт?» (donecard.js) }. → open(task) — the window.
export function setupTaskReports({ config, queue, notify, quick, openTask, openTaskId, offer, workTypes = () => [] }) {
  const read = async (task, text, keys) => {
    const response = await fetch('/api/tasks/report/read', { method: 'POST',
      headers: { Authorization: `Bearer ${await getSetting('ownerToken')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: task.title, text, keys }) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error ?? 'ИИ сейчас недоступен — заполните поля сами');
    return body.values ?? {};
  };
  const save = (task, change) => queue(makeTaskChange(task.id, change)).then(() => { notify(`Отчёт сохранён: «${task.title}»`); return true; }, (error) => { notify(error.message); return false; });
  const createTask = async (change) => {
    const id = crypto.randomUUID();
    try { await queue(makeTaskChange(id, change)); } catch (error) { notify(error.message); return; }
    notify(`Следующая задача: «${change.title}»`, { label: 'Открыть', run: () => openTask(id) });
  };
  const open = (task) => openReportSheet(task, { config, read: has('ai') ? read : null, save, createTask, notify, fromWorks: (item) => reportFromWorks(item.works, workTypes(), config.works?.billable_step_min) });

  taskReports.offer = (task) => { if (openTaskId() === task.id) offer(task); };
  taskReports.cancel = (task) => openCancelSheet(task, { reasons: config.tasks?.cancel_reasons ?? [],
    pick: (reason) => quick.act(task, cancelChange(task, reason), reason ? `Отменено: «${task.title}» — ${reason.trim()}` : `Отменено: «${task.title}»`) });
  return { open };
}
