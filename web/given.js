// A task and the people of the tasks app (CONCEPT.md §2.16), the client's side. A task given to me carries `given` (who keeps it, whether I
// answered); my own task given to someone — `share`. What I may change, what is added to a change, who sees a comment. Pure.
import { sharedWith } from './taskfold.js';
import { partyName } from './parties.js';
import { SHARE_FIELDS, PERSON_STATUSES, REFUSED_WORDS } from './sharefields.js';

// Set once by app.js, as taskReports and taskMoves are: the people I can give a task to and the window «Поручить» (givesheet.js).
export const giving = { people: () => [], open: null };

export const userOf = (id) => partyName(`user:${id}`);
// Who sees the shared comments besides me: the keeper of a task given to me, the people mine is given to.
export const watchersOf = (task) => (task?.given ? [userOf(task.given.keeper)] : sharedWith(task).map((item) => userOf(item.user)));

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

// «Поручить»: what is written into my task. `client` — what of the client the person sees, or null.
export function giveChange(task, user, client = null) {
  const before = sharedWith(task).filter((item) => item.user !== user).map((item) => ({ user: item.user, state: 'revoked' }));
  return { op: 'update', share: { mode: 'one', client }, share_set: [...before, { user, state: 'offered' }], roles: { executors: [`user:${user}`], controller: 'me' },
    ...(['inbox', 'doing', 'deferred', 'waiting'].includes(task.status) ? { status: 'todo' } : {}) };
}
export const takeBackChange = (task) => ({ op: 'update', share_set: sharedWith(task).map(({ user }) => ({ user, state: 'revoked' })), roles: { executors: ['me'], controller: null } });
export const answerChange = (me, state, reason = '') => ({ op: 'update', share_set: [{ user: me, state, ...(reason.trim() ? { reason: reason.trim().slice(0, 500) } : {}) }] });

// «Анна · ждёт ответа», «от Олег · новая» — a word under the title in a list.
const STATES = { offered: 'ждёт ответа', accepted: 'принято', declined: 'отказ' };
export function sharePart(task) {
  if (task.given) return `от: ${userOf(task.given.keeper)}${task.given.state === 'offered' ? ' · новая' : ''}`;
  const people = (task.share?.people ?? []).filter((item) => item.state !== 'revoked');
  const last = people.find((item) => item.state !== 'declined') ?? people.at(-1);
  // A refusal says something until the task is dealt with: given on, or taken up.
  return last && (last.state !== 'declined' || task.status === 'inbox') ? `${userOf(last.user)} · ${STATES[last.state]}` : null;
}

// What others gave me and I have not answered: said over the lists and on the button «Задачи», or it would wait unseen in «Входящие».
export const unanswered = (tasks) => tasks.filter((task) => task.given?.state === 'offered');

// A comment of a shared task is seen by its people unless «Только мне» was chosen; the choice holds while the app is open.
const privately = new Set();
export const commentsShared = (task) => watchersOf(task).length > 0 && !privately.has(task.id);
export const setCommentsShared = (taskId, shared) => { if (shared) privately.delete(taskId); else privately.add(taskId); };
// The record of what was written (shared.js makeEntry) as a shared comment: it stands by itself, linked to nothing of mine.
export function asComment(entry, taskId) {
  const { text, media, data } = entry.event.payload;
  const { reply_to: _reply, ...event } = entry.event;
  return { ...entry, event: { ...event, payload: { ...(text !== undefined ? { text } : {}), ...(media ? { media } : {}), data: { ...(data?.rich_text ? { rich_text: data.rich_text } : {}), comment: { task: taskId, shared: true } } } } };
}
export const commentOf = (event) => event?.payload?.data?.comment ?? null;
// A comment the server no longer takes (the task was taken back): the words stay with the writer as a note.
export function asNote(entry, id) {
  const { comment: _comment, ...data } = entry.event.payload.data ?? {};
  const { data: _data, ...payload } = entry.event.payload;
  return { ...entry, event: { ...entry.event, id, payload: { ...payload, ...(Object.keys(data).length ? { data } : {}) } } };
}
