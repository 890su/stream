// The top of a task's page that has to do with another person of the tasks app (CONCEPT.md §2.16): whose task it is, the client's number and
// address, «Принять» and «Отказаться»; on my own task — who has it, their answer, «Забрать»; the choice of who sees a comment.
import { icon } from './icons.js';
import { contactLinks } from './taskcard.js';
import { isOpen } from './taskfold.js';
import { answerChange, commentsShared, giving, readersOf, setCommentsShared, takeBackChange, takeBackOne, userOf, watchersOf } from './given.js';
import { openDeclineSheet } from './givesheet.js';
import { sharedData } from './sharedstore.js';
import { has } from './features.js';

const element = (tag, className, text) => Object.assign(document.createElement(tag), { className: className ?? '', ...(text !== undefined ? { textContent: text } : {}) });
const button = (className, text, onClick) => { const node = element('button', className, text); node.type = 'button'; node.onclick = onClick; return node; };
const ANSWERS = { offered: 'ждёт ответа', accepted: 'принято', declined: 'отказ' };

// `save(change)` → Promise<boolean>. null — nothing to say about this task.
// `give: false` — the page has «Исполнитель» for giving it on.
export function sharedBlock(task, { save, notify, give: offer = true }) {
  const box = element('section', 'shared-block');
  box.setAttribute('aria-label', 'Кому поручено');
  if (task.given) {
    const { keeper, state, client } = task.given;
    // A task of a project the person is a member of (project app stage 2): whose project it is; nothing to accept or refuse.
    const member = task.given.via === 'project';
    box.append(element('p', 'shared-who', member ? `Проект ведёт: ${userOf(keeper)}` : `Поручение от: ${userOf(keeper)}`));
    // Given to several (stage 3): «кто первый» says how many more may take it, «вместе» — with whom.
    if (task.given.mode === 'first' && state === 'offered' && task.given.others) box.append(element('p', 'hint', `Предложено ещё ${task.given.others} — возьмёт первый, кто примет`));
    const along = (task.roles?.executors ?? []).filter((party) => party.startsWith('user:'));
    if (task.given.mode === 'together' && along.length) box.append(element('p', 'hint', `Вместе с: ${along.map((party) => userOf(party.slice(5))).join(', ')}`));
    if (client) {
      if (client.name) box.append(element('p', 'shared-client', `Клиент: ${client.name}`));
      const links = element('div', 'card-contacts');
      for (const link of contactLinks({ person: { phones: client.phone ? [client.phone] : [], addresses: client.address ? [client.address] : [] } })) {
        const node = Object.assign(element('a', `chip suggest card-contact ${link.kind}`), { href: link.href });
        node.append(icon(link.kind === 'tel' ? 'phone' : 'pin', 'chip-icon'), link.text);
        if (link.kind === 'map') { node.target = '_blank'; node.rel = 'noopener'; }
        links.append(node);
      }
      if (links.childElementCount) box.append(links);
    }
    const me = sharedData().me;
    const decline = button('link-button', 'Отказаться', () => openDeclineSheet(task, { save: async (reason) => { const ok = await save(answerChange(me, 'declined', reason)); if (ok) notify('Вы отказались от задачи'); return ok; } }));
    if (state === 'offered') {
      const row = element('div', 'shared-actions');
      row.append(button('primary', 'Принять', async () => { if (await save(answerChange(me, 'accepted'))) notify('Принято'); }), decline);
      box.append(row);
    } else if (isOpen(task) && !member) box.append(decline);
    return box;
  }
  const people = (task.share?.people ?? []).filter((item) => item.state !== 'revoked');
  const open = isOpen(task) && !task.filed;
  for (const person of people) {
    const row = element('div', 'shared-person');
    row.append(element('span', 'shared-who', userOf(person.user)), element('span', `shared-state ${person.state}`, ANSWERS[person.state] + (person.reason ? `: ${person.reason}` : '')));
    if (open && person.state !== 'declined') row.append(button('link-button', 'Забрать', () => { if (confirm(`Забрать задачу? ${userOf(person.user)} больше не увидит её.`)) void save(people.length > 1 ? takeBackOne(task, person.user) : takeBackChange(task)); }));
    box.append(row);
  }
  if (task.status === 'review' && task.roles?.controller === 'me' && watchersOf(task).length) {
    const row = element('div', 'shared-actions');
    row.append(button('primary', 'Принять работу', async () => { if (await save({ op: 'update', status: 'done' })) notify('Работа принята'); }),
      button('link-button', 'Вернуть в работу', async () => { if (await save({ op: 'update', status: 'todo' })) notify('Возвращено в работу. Что исправить, напишите в комментарии'); }));
    box.append(row);
    return box;
  }
  if (offer && open && giving.open && giving.people().length) {
    const give = button('chip suggest', '', () => giving.open(task));
    give.append(icon('person', 'chip-icon'), people.some((item) => item.state !== 'declined') ? 'Поручить другому' : 'Поручить в приложении');
    box.append(give);
  }
  return box.childElementCount ? box : null;
}

// «Видно: Анна» · «Только мне» over the comments of a shared task; null — the task is only mine.
export function commentAudience(task, redraw) {
  const watchers = readersOf(task);
  if (!watchers.length) return null;
  // The project app keeps nothing of one's own (projectapp.js): what is written in a task is said to its people.
  if (!has('own')) { const line = element('p', 'details-meta comment-audience', `Видно: ${watchers.join(', ')}`); return line; }
  const row = element('div', 'chips comment-audience');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Кто увидит комментарий');
  const shared = commentsShared(task);
  for (const [value, title] of [[true, `Видно: ${watchers.join(', ')}`], [false, 'Только мне']]) {
    const chip = button(`chip ${shared === value ? 'on' : 'suggest'}`, title, () => { setCommentsShared(task.id, value); redraw(); });
    chip.setAttribute('aria-pressed', String(shared === value));
    row.append(chip);
  }
  return row;
}
