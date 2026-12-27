// «Участники» of a project in its settings (project app design docs/plans/2026-12-25-project-app-design.md, stage 2): people of the tasks app
// the project is open to — «Все задачи» or «Только свои», «Видит деньги», «Видит клиентов», «И вложенные» — and how many tasks each will see.
// `membersChange` and `visibleCount` are pure (tested in node); `membersBlock` draws the block.
import { isOpen } from './taskfold.js';
import { userOf } from './given.js';
import { element } from './dom.js';

// The whole list again with one member changed (`patch` — fields), added (not there yet) or taken out (`patch` null).
export function membersChange(project, user, patch) {
  const members = project.members ?? [];
  const there = members.some((member) => member.user === user);
  const next = patch === null ? members.filter((member) => member.user !== user)
    : there ? members.map((member) => (member.user === user ? { ...member, ...patch } : member))
    : [...members, { user, sees: 'own', money: false, ...patch }];
  return { members: next.map(({ user: id, sees, money, clients, nested, queue }) => ({ user: id, sees, money: Boolean(money), ...(clients ? { clients: true } : {}), ...(nested ? { nested: true } : {}), ...(queue ? { queue: true } : {}) })) };
}

// The open tasks a member will see: of the project (and the ones inside it with «nested»), all of them or theirs.
export function visibleCount(project, tasks, member, projects = []) {
  const inside = new Set([project.id]);
  if (member.nested) {
    let grew = true;
    while (grew) { grew = false; for (const item of projects) if (item.parent && inside.has(item.parent) && !inside.has(item.id)) { inside.add(item.id); grew = true; } }
  }
  const mine = (task) => (task.roles?.executors ?? []).includes(`user:${member.user}`) || task.createdBy === `contact:user:${member.user}`;
  return tasks.filter((task) => isOpen(task) && !task.trashed && inside.has(task.project) && (member.sees === 'all' || mine(task))).length;
}

function chip(title, on, run) {
  const node = element('button', `chip ${on ? 'on' : 'suggest'}`, title);
  node.type = 'button';
  node.setAttribute('aria-pressed', String(on));
  node.onclick = run;
  return node;
}
const tasksWord = (count) => (count % 10 === 1 && count % 100 !== 11 ? 'задачу' : [2, 3, 4].includes(count % 10) && ![12, 13, 14].includes(count % 100) ? 'задачи' : 'задач');

// actions: { saveProject(change), appPeople() → [{ id, name }], tasks(), projects() }
export function membersBlock(project, actions) {
  const box = element('div', 'project-field project-members');
  box.append(element('p', 'picker-section', 'Участники'));
  const save = (user, patch) => actions.saveProject(membersChange(project, user, patch));
  const hasInside = (actions.projects?.() ?? []).some((item) => item.parent === project.id);
  for (const member of project.members ?? []) {
    const row = element('div', 'project-member');
    const head = element('div', 'project-member-head');
    head.append(element('span', 'project-member-name', userOf(member.user)));
    const remove = element('button', 'icon-button project-member-remove', '×');
    remove.type = 'button';
    remove.title = 'Убрать из проекта';
    remove.setAttribute('aria-label', `Убрать ${userOf(member.user)} из проекта`);
    remove.onclick = () => save(member.user, null);
    head.append(remove);
    const chips = element('div', 'chips');
    chips.append(chip('Все задачи', member.sees === 'all', () => save(member.user, { sees: 'all' })), chip('Только свои', member.sees === 'own', () => save(member.user, { sees: 'own' })),
      chip('Видит деньги', Boolean(member.money), () => save(member.user, { money: !member.money })), chip('Видит клиентов', Boolean(member.clients), () => save(member.user, { clients: !member.clients })),
      ...(hasInside ? [chip('И вложенные', Boolean(member.nested), () => save(member.user, { nested: !member.nested }))] : []));
    if (project.handler && member.sees === 'own') chips.append(chip('Входящие заявки', Boolean(member.queue), () => save(member.user, { queue: !member.queue })));
    const count = visibleCount(project, actions.tasks?.() ?? [], member, actions.projects?.() ?? []);
    const what = member.sees === 'all' ? `Видит ${count} ${tasksWord(count)} проекта, добавляет и правит их.` : `Видит ${count} ${tasksWord(count)}, где исполнитель, и добавляет новые.`;
    row.append(head, chips, element('p', 'details-meta', `${what} ${member.money ? 'Видит суммы.' : 'Суммы скрыты, кроме своих расходов.'} ${member.clients ? 'Видит клиентов всех задач.' : 'Клиента видит в своих задачах.'}`));
    box.append(row);
  }
  const free = (actions.appPeople?.() ?? []).filter((person) => !(project.members ?? []).some((member) => member.user === person.id));
  const add = element('button', 'link-button', '+ Добавить человека');
  add.type = 'button';
  add.onclick = () => { // the choice stands where the link was
    if (!free.length) { add.replaceWith(element('p', 'details-meta', 'Добавить можно того, у кого есть приложение «Задачи»: «Пригласить в приложение» — в карточке контакта.')); return; }
    const pick = element('div', 'chips');
    pick.append(...free.map((person) => chip(person.name, false, () => save(person.id, {}))));
    add.replaceWith(pick);
  };
  box.append(add, element('p', 'details-meta', 'Участники видят задачи проекта по своим правам и пишут в них. Ваши чаты, заметки и другие проекты им не видны.'));
  return box;
}
