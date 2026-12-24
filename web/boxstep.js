// The box of a task in its head (owner, 2026-12-24, docs/plans/2026-12-24-task-cut-prototype): «Жду ⌄» — where the task is now; a tap
// lists the boxes, a pick moves it there at once (with «Вернуть») and a second step under the list makes it exact: a time for
// «Сегодня» and «Завтра», a day (needed) and a time for «Запланировано», a year and a goal for «Когда-нибудь», a project for
// «Следующие», whom or what we wait for and when to check for «Жду». Every step but the day may be skipped.
// `stepDays` and `checkReminder` are pure, tested in node.
import { BOXES, boxOf, boxTitle, boxChange, localDay, addDays } from './boxes.js';
import { changeFor } from './taskactions.js';
import { icon } from './icons.js';
import { backStack } from './backclose.js';

const element = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
const weekday = new Intl.DateTimeFormat('ru', { weekday: 'short' });
const short = (day) => `${weekday.format(new Date(`${day}T00:00:00`))} ${Number(day.slice(8))}.${day.slice(5, 7)}`;

// The days offered for «Запланировано»: the day after tomorrow, the next Saturday and Monday, in a week, in a month — [{ label, day }].
export function stepDays(now = new Date()) {
  const today = localDay(now);
  const ahead = (weekdayIndex) => { const gap = ((weekdayIndex - now.getDay() + 7) % 7) || 7; return addDays(today, Math.max(gap, 2)); };
  const month = new Date(now); month.setMonth(month.getMonth() + 1);
  const days = [['послезавтра', addDays(today, 2)], [null, ahead(6)], [null, ahead(1)], ['через неделю', addDays(today, 7)], ['через месяц', localDay(month)]];
  const seen = new Set();
  return days.filter(([, day]) => !seen.has(day) && seen.add(day)).map(([label, day]) => ({ label: label ?? short(day), day }));
}

// «Проверить через N дней» of «Жду»: a reminder at 09:00 of that day, added to the task's own (at most five).
export function checkReminder(task, days, now = new Date()) {
  const at = new Date(`${addDays(localDay(now), days)}T09:00:00`);
  return { reminders: [...(task.reminders ?? []), { id: `check-${days}d-${at.getTime().toString(36)}`, at: at.toISOString() }].slice(-5) };
}

const TIMES = [['без времени', null], ['9:00', '09:00'], ['12:00', '12:00'], ['18:00', '18:00']];

// deps: { act(task, change, message), now(), projects(), goals(), nameOf(party), parties(task) — who may be waited for, onField(task, key) }.
// `now()` of the task — the task as it is now (it moves under the open menu).
export function boxButton(taskNow, deps) {
  const task = taskNow();
  const box = boxOf(task, deps.now?.() ?? new Date());
  const head = element('button', 'box-head');
  head.type = 'button';
  head.title = 'Где задача — переложить';
  head.setAttribute('aria-haspopup', 'menu');
  head.append(element('span', 'box-head-title', boxTitle(box) || 'Задача'), icon('chevron', 'ui-icon'));
  head.onclick = (event) => { event.stopPropagation(); openBoxMenu(head, taskNow, deps); };
  return head;
}

function openBoxMenu(anchor, taskNow, deps) {
  document.querySelector('.box-pop')?.remove();
  const menu = element('div', 'pop-menu box-pop');
  menu.setAttribute('role', 'menu');
  let release = null;
  const close = () => { release?.(); release = null; menu.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', escape); };
  const outside = (event) => { if (!menu.contains(event.target) && !anchor.contains(event.target)) close(); };
  const escape = (event) => { if (event.key === 'Escape') close(); };
  const now = () => deps.now?.() ?? new Date();
  let step = null;
  let picked = {};
  const act = (change, message) => { const task = taskNow(); if (Object.keys(change).length) deps.act(task, change, message); };

  function draw() {
    const task = taskNow();
    const here = boxOf(task, now());
    menu.replaceChildren();
    for (const { id, title, icon: name } of BOXES) {
      const row = element('button', `box-pop-row${id === here ? ' here' : ''}${id === step ? ' open' : ''}`);
      row.type = 'button';
      row.setAttribute('role', 'menuitem');
      row.append(icon(name, 'ui-icon'), element('span', '', title));
      if (id === here) row.append(element('small', '', 'сейчас здесь'));
      row.onclick = () => {
        picked = {};
        // «Запланировано» waits for its day; the others move at once and may be made exact.
        if (id !== 'scheduled' && id !== here) act(boxChange(task, id, { now: now() }), `Задача — в «${title}»`);
        step = STEPS[id] ? id : null;
        if (!step) { close(); return; }
        draw();
      };
      menu.append(row);
    }
    if (step) menu.append(stepNode(step));
  }

  const chipRow = (items, isOn, run) => {
    const row = element('div', 'chips box-pop-chips');
    for (const item of items) {
      const chip = element('button', `chip ${isOn(item) ? 'on' : 'suggest'}`, item.label);
      chip.type = 'button';
      chip.onclick = () => run(item);
      row.append(chip);
    }
    return row;
  };
  const caption = (text) => element('p', 'box-pop-cap', text);

  const STEPS = {
    today: () => [caption('Во сколько'), chipRow(TIMES.map(([label, time]) => ({ label, time })), (item) => (taskNow().start?.time ?? null) === item.time,
      (item) => { act({ start: { date: localDay(now()), time: item.time } }, item.time ? `Сегодня в ${item.label}` : 'Сегодня, без времени'); close(); })],
    tomorrow: () => [caption('Во сколько'), chipRow(TIMES.map(([label, time]) => ({ label, time })), (item) => (taskNow().start?.time ?? null) === item.time,
      (item) => { act({ start: { date: addDays(localDay(now()), 1), time: item.time } }, item.time ? `Завтра в ${item.label}` : 'Завтра, без времени'); close(); })],
    scheduled: () => {
      const pick = element('input', 'box-pop-date');
      Object.assign(pick, { type: 'date', min: addDays(localDay(now()), 2), value: picked.day ?? '' });
      pick.onchange = () => { picked.day = pick.value || null; draw(); };
      const done = element('button', 'chip on box-pop-done', 'Готово');
      done.type = 'button';
      done.disabled = !picked.day;
      done.onclick = () => {
        const task = taskNow();
        act(boxChange(task, 'scheduled', { now: now(), date: picked.day, time: picked.time ?? null }), `Запланировано: ${short(picked.day)}${picked.time ? ` ${picked.time}` : ''}`);
        close();
      };
      return [caption('День — нужен'), chipRow(stepDays(now()), (item) => picked.day === item.day, (item) => { picked.day = item.day; draw(); }), pick,
        caption('Время'), chipRow(TIMES.map(([label, time]) => ({ label, time })), (item) => (picked.time ?? null) === item.time, (item) => { picked.time = item.time; draw(); }), done];
    },
    someday: () => {
      const year = now().getFullYear();
      const years = [{ label: `этот, ${year}`, year }, { label: `следующий, ${year + 1}`, year: year + 1 }, { label: `через год, ${year + 2}`, year: year + 2 }, { label: 'без года', year: null }];
      const goals = (deps.goals?.() ?? []).filter((goal) => goal.status !== 'archived' && goal.status !== 'deleted').slice(0, 8);
      return [caption('Год'), chipRow(years, (item) => (taskNow().someday_year ?? null) === item.year, (item) => act({ someday_year: item.year }, item.year ? `Когда-нибудь: ${item.year}` : 'Когда-нибудь, без года')),
        ...(goals.length ? [caption('Цель'), chipRow(goals.map((goal) => ({ label: goal.title, id: goal.id })), (item) => taskNow().goal === item.id, (item) => act({ goal: item.id }, `Цель: ${item.label}`))] : []),
        skip('Готово')];
    },
    next: () => {
      const projects = (deps.projects?.() ?? []).filter((project) => project.status === 'active' || !project.status).slice(0, 10);
      return [caption('Проект'), chipRow([...projects.map((project) => ({ label: project.title, id: project.id })), { label: 'без проекта', id: null }], (item) => (taskNow().project ?? null) === item.id,
        (item) => { act({ project: item.id }, item.id ? `Проект: ${item.label}` : 'Без проекта'); close(); }), skip('Пропустить')];
    },
    waiting: () => {
      const task = taskNow();
      const people = (deps.parties?.(task) ?? []).map((party) => ({ label: deps.nameOf?.(party) ?? party, party }));
      return [caption('Кого или чего ждём'), chipRow([...people, { label: 'другую задачу или человека…', party: null }], (item) => item.party && task.waitingFor?.party === item.party,
        (item) => { if (!item.party) { close(); deps.onField?.(task, 'wait'); return; } act(changeFor('wait', task, item.party), `Ждём: ${item.label}`); }),
        caption('Напомнить проверить'), chipRow([{ label: 'через день', days: 1 }, { label: 'через 3 дня', days: 3 }, { label: 'через неделю', days: 7 }], () => false,
          (item) => { act(checkReminder(taskNow(), item.days, now()), `Проверить ${item.label}`); close(); }), skip('Готово')];
    },
  };
  function stepNode(id) {
    const box = element('div', 'box-pop-step');
    box.append(...STEPS[id]());
    return box;
  }
  function skip(label) {
    const node = element('button', 'chip suggest box-pop-done', label);
    node.type = 'button';
    node.onclick = () => close();
    return node;
  }

  draw();
  document.body.append(menu);
  const rect = anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${rect.bottom + 4}px`;
  menu.style.maxHeight = `${Math.max(200, window.innerHeight - rect.bottom - 16)}px`;
  release = backStack?.opened(() => { release = null; close(); }) ?? null;
  setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', escape); });
}
