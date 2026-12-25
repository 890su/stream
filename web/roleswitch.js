// «Сегодня» and «Фокус» of the tasks app by the person's role (design docs/plans/2026-12-25-tasks-app-manager-design.md, stage 1): «Всё» —
// every task they have a role in (a project's task they only see stays on its board, viewstate.js), «Делаю я», «Поручил я», «Участвую».
// The role is the view's `whose`; `roleChips` draws the switch over a box.
import { BOXES } from './boxes.js';

export const APP_ROLES = [{ id: 'all', title: 'Всё' }, { id: 'mine', title: 'Делаю я' }, { id: 'gave', title: 'Поручил я' }, { id: 'part', title: 'Участвую' }];
// Where the app with «Сегодня и Фокус» opens.
export const APP_TODAY = Object.freeze({ when: 'all', whose: 'all', where: Object.freeze({}), box: 'today', filter: null });
export const APP_BOXES = BOXES;

export function roleChips(view, onPick) {
  const row = document.createElement('div');
  row.className = 'chips role-switch';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Чьи задачи');
  for (const role of APP_ROLES) {
    const on = (view.whose ?? 'all') === role.id;
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `chip ${on ? 'on' : 'suggest'}`;
    chip.textContent = role.title;
    chip.setAttribute('aria-pressed', String(on));
    chip.onclick = () => { if (!on) onPick({ ...view, whose: role.id }); };
    row.append(chip);
  }
  return row;
}
