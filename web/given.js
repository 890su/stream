// A task and the people of the tasks app (CONCEPT.md §2.16), the client's side. A task given to me carries `given` (who keeps it, whether I
// answered); my own task given to someone — `share`. What I may change, what is added to a change, who sees a comment. Pure.
import { sharedWith } from './taskfold.js';
import { partyName } from './parties.js';
import { SHARE_FIELDS, PERSON_STATUSES, REFUSED_WORDS, PROJECT_FIELDS } from './sharefields.js';

// Set once by app.js, as taskReports and taskMoves are: the people I can give a task to and the window «Поручить» (givesheet.js).
export const giving = { people: () => [], open: null };

export const userOf = (id) => partyName(`user:${id}`);
// Who sees the shared comments besides me: the keeper of a task given to me, the people mine is given to.
export const watchersOf = (task) => (task?.given ? [userOf(task.given.keeper)] : sharedWith(task).map((item) => userOf(item.user)));
// The people of the tasks app who read my comment in a task of mine (project app stage 3): those it is given to, the ones in its roles and
// the members of its project it is open to (`readers`, feedmodel.js). Ids. A task given to me — its keeper.
export function readerIds(task) {
  if (!task) return [];
  if (task.given) return [task.given.keeper];
  const parties = [...Object.values(task.roles ?? {}).flat(), String(task.createdBy ?? '').replace(/^contact:/, '')];
  const users = [...sharedWith(task).map((item) => item.user), ...(task.readers ?? []), ...parties.filter((party) => typeof party === 'string' && party.startsWith('user:')).map((party) => party.slice(5))];
  return [...new Set(users)];
}
export const readersOf = (task) => readerIds(task).map(userOf);

// The change as it may be sent: { change, refused } — `refused` names what only the keeper changes; `change` is null when nothing is left.
export function prepareChange(task, change) {
  if (!task?.given) {
    // My own task handed on by hand: those who held it through the app no longer do.
    const executors = change.roles?.executors;
    const left = executors && !change.share_set ? sharedWith(task).filter((item) => !executors.includes(`user:${item.user}`)) : [];
    return { change: left.length ? { ...change, share_set: left.map(({ user }) => ({ user, state: 'revoked' })) } : change, refused: [] };
  }
  const next = {};
  const refused = [];
  // A task of a project the person is a member of (project app stage 2): by the project's table; the server checks it again.
  if (task.given.via === 'project' || task.given.sees) {
    const all = task.given.sees === 'all';
    const doer = all || (task.roles?.executors ?? []).includes('me');
    const maker = all || task.createdBy === 'me';
    for (const [key, value] of Object.entries(change)) {
      if (key === 'op') { next.op = value; continue; }
      const rule = PROJECT_FIELDS[key];
      if (rule === 'own' || (rule === 'maker' && maker) || (rule === 'all' && all) || (rule === 'doer' && doer) || (rule === 'roles' && (all || value.executors?.every((party) => party === 'me')))) next[key] = value;
      else if (rule || SHARE_FIELDS[key]?.write !== 'drop') refused.push(REFUSED_WORDS[key] ?? (key === 'roles' ? 'исполнителя' : 'это'));
    }
    return { change: Object.keys(next).some((key) => key !== 'op') ? next : null, refused };
  }
  for (const [key, value] of Object.entries(change)) {
    if (key === 'op') { next.op = value; continue; }
    if (key === 'roles') { if (value.executors && value.executors.some((party) => party !== 'me')) refused.push('исполнителя'); continue; }
    if (key === 'status' && value === 'cancelled') { refused.push('отмену'); continue; }
    if (key === 'status' && !PERSON_STATUSES.includes(value)) continue;
    const write = SHARE_FIELDS[key]?.write;
    if (write === 'no') refused.push(REFUSED_WORDS[key] ?? 'это');
    else if (write !== 'drop') next[key] = value;
  }
  return { change: Object.keys(next).some((key) => key !== 'op') ? next : null, refused };
}
export const refusedText = (refused) => (refused.includes('отмену') ? 'Отменить может тот, кто поручил. Вы можете отказаться от задачи' : `Меняет тот, кто поручил: ${[...new Set(refused)].join(', ')}`);

// How a task is given to several (tasks app design, stage 3): «Кто первый» — the first who accepts takes it, the others lose it;
// «Вместе» — one task, its items and works shared, «Готово» by anyone; «Каждому своя» — a copy for each (`eachCopy`).
export const GIVE_MODES = { first: 'Кто первый', together: 'Вместе', each: 'Каждому своя' };

// «Поручить»: what is written into my task. `users` — one id or several; `client` — what of the client they see, or null; `mode` —
// 'first' or 'together' for several (one person is always 'one').
export function giveChange(task, users, client = null, mode = 'first') {
  const list = [].concat(users);
  const how = list.length > 1 ? mode : 'one';
  const before = sharedWith(task).filter((item) => !list.includes(item.user)).map((item) => ({ user: item.user, state: 'revoked' }));
  // «Кто первый»: nobody does it until someone takes it (the server names them then).
  const executors = how === 'first' ? [] : list.map((user) => `user:${user}`);
  return { op: 'update', share: { mode: how, client }, share_set: [...before, ...list.map((user) => ({ user, state: 'offered' }))], roles: { executors, controller: 'me' },
    ...(['inbox', 'doing', 'deferred', 'waiting'].includes(task.status) ? { status: 'todo' } : {}) };
}

// «Каждому своя»: a new task like `task` given to `user` alone — what the person needs to do it, not my planning of it.
export function eachCopy(task, user, client = null, newId = () => crypto.randomUUID()) {
  return { op: 'create', title: task.title, status: 'todo', ...(task.note ? { note: task.note } : {}), ...(task.due ? { due: task.due } : {}),
    ...(task.project ? { project: task.project, section: task.section ?? null } : {}), ...(task.priority ? { priority: task.priority } : {}),
    ...(task.counterparty ? { counterparty: task.counterparty } : {}),
    ...(task.items?.length ? { items_add: task.items.map(({ text }) => ({ id: newId(), text })) } : {}),
    roles: { author: 'me', responsible: 'me', executors: [`user:${user}`], controller: 'me' },
    share: { mode: 'one', client }, share_set: [{ user, state: 'offered' }] };
}
// «Забрать» from one of several: the others keep it; the last one taken back returns it to me.
export function takeBackOne(task, user) {
  const left = sharedWith(task).filter((item) => item.user !== user);
  if (!left.length) return takeBackChange(task);
  return { op: 'update', share_set: [{ user, state: 'revoked' }], roles: { executors: (task.roles?.executors ?? []).filter((party) => party !== `user:${user}`) } };
}
export const takeBackChange = (task) => ({ op: 'update', share_set: sharedWith(task).map(({ user }) => ({ user, state: 'revoked' })), roles: { executors: ['me'], controller: null } });
export const answerChange = (me, state, reason = '') => ({ op: 'update', share_set: [{ user: me, state, ...(reason.trim() ? { reason: reason.trim().slice(0, 500) } : {}) }] });

// «Анна · ждёт ответа», «от Олег · новая» — a word under the title in a list.
const STATES = { offered: 'ждёт ответа', accepted: 'принято', declined: 'отказ' };
export function sharePart(task) {
  // A task of a project the person is a member of: the project says whose it is; under the title — who does it, if not me.
  if (task.given?.via === 'project') return (task.roles?.executors ?? []).filter((party) => party.startsWith('user:')).map((party) => userOf(party.slice(5))).join(', ');
  if (task.given) return `от: ${userOf(task.given.keeper)}${task.given.state === 'offered' ? ' · новая' : ''}`;
  const people = (task.share?.people ?? []).filter((item) => item.state !== 'revoked');
  const open = people.filter((item) => ['offered', 'accepted'].includes(item.state));
  // Several: «Анна, Пётр · кто первый», «Анна, Пётр · вместе, принято 1».
  if (open.length > 1) {
    const names = open.map((item) => userOf(item.user)).join(', ');
    const took = open.filter((item) => item.state === 'accepted').length;
    return task.share.mode === 'first' ? `${names} · кто первый` : `${names} · вместе${took ? `, принято ${took}` : ''}`;
  }
  const last = people.find((item) => item.state !== 'declined') ?? people.at(-1);
  // A refusal says something until the task is dealt with: given on, or taken up.
  return last && (last.state !== 'declined' || task.status === 'inbox') ? `${userOf(last.user)} · ${STATES[last.state]}` : null;
}

// What others gave me and I have not answered: said over the lists and on the button «Задачи», or it would wait unseen in «Входящие».
export const unanswered = (tasks) => tasks.filter((task) => task.given?.state === 'offered');

// A comment of a shared task is seen by its people unless «Только мне» was chosen; the choice holds while the app is open.
const privately = new Set();
export const commentsShared = (task) => readerIds(task).length > 0 && !privately.has(task.id);
export const setCommentsShared = (taskId, shared) => { if (shared) privately.delete(taskId); else privately.add(taskId); };
// The record of what was written (shared.js makeEntry) as a shared comment: it stands by itself, linked to nothing of mine.
export function asComment(entry, taskId) {
  const { text, media, data } = entry.event.payload;
  const { reply_to: _reply, ...event } = entry.event;
  return { ...entry, event: { ...event, payload: { ...(text !== undefined ? { text } : {}), ...(media ? { media } : {}), data: { ...(data?.rich_text ? { rich_text: data.rich_text } : {}), comment: { task: taskId, shared: true } } } } };
}
// An answer to the task's client (tasks app manager, stage 2): a comment marked for the client; the server sends it through the owner's channel.
export function asClientReply(entry, taskId) {
  const made = asComment(entry, taskId);
  return { ...made, event: { ...made.event, payload: { ...made.event.payload, data: { ...made.event.payload.data, comment: { task: taskId, shared: true, client: true } } } } };
}
export const commentOf = (event) => event?.payload?.data?.comment ?? null;
// A comment the server no longer takes (the task was taken back): the words stay with the writer as a note.
export function asNote(entry, id) {
  const { comment: _comment, ...data } = entry.event.payload.data ?? {};
  const { data: _data, ...payload } = entry.event.payload;
  return { ...entry, event: { ...entry.event, id, payload: { ...payload, ...(Object.keys(data).length ? { data } : {}) } } };
}
