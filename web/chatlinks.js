// A chat and its tasks by contact (owner, 2026-12-06: «привязка будет конкретно по чату или контакту в роли»): the tasks
// of a chat are those whose messages it holds (as the queue counts them) and those with the chat's party in a role; a link
// puts the party into the task's roles as «Участник», an unlink takes it out of every role and the chat's messages out
// of the task. All pure (tested in node); convquick.js writes the changes.
import { tileTasks } from './convlist.js';
import { conversationParty } from './cardtalk.js';
import { isOpen } from './taskfold.js';
import { removeParticipant } from './participants.js';
import { LIST_ROLES } from './parties.js';

// `party` holds any role of the task.
export const hasParty = (task, party) => Boolean(party) && Object.values(task.roles ?? {}).some((value) => (Array.isArray(value) ? value.includes(party) : value === party));

const partiesOf = (conversation) => (conversation.parts ?? [conversation]).map(conversationParty).filter(Boolean);

// The chat's open tasks: those of its messages first (tileTasks — the head's own first), then those with its party in a
// role, the latest changed first; none twice, none closed, filed or unconfirmed.
export function chatTasks(conversation, tasks = [], now = new Date()) {
  const own = tileTasks(conversation, now);
  const parties = partiesOf(conversation);
  if (!parties.length) return own;
  const seen = new Set(own.map((task) => task.id));
  const roled = tasks.filter((task) => !seen.has(task.id) && isOpen(task) && !task.filed && !task.unconfirmed && parties.some((party) => hasParty(task, party)))
    .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
  return [...own, ...roled];
}

// The task change that links the chat's party as «Участник»; null — no party or it is in the task already.
export function linkPartyChange(task, party) {
  if (!party || hasParty(task, party)) return null;
  return { op: 'update', roles: { members: [...(task.roles?.members ?? []), party] } };
}

// The messages of this chat the task holds.
export function chatMessageIds(conversation, task) {
  const mine = new Set(conversation.views.filter((view) => !view.deleted).map((view) => view.id));
  return (task.messages ?? []).filter((id) => mine.has(id));
}

// A person out of the task (× of a tile, «Убрать из задачи»; owner, 2026-12-24): out of every role, not answered no more, and
// the messages of their chat out of it too — the chat would bring them back as a plain member (taskdetails.js messageParties).
// `conversation` — their chat, or null.
export function leaveChange(task, party, conversation) {
  const ids = conversation ? chatMessageIds(conversation, task) : [];
  return { roles: removeParticipant(task.roles, party), ...((task.muted ?? []).includes(party) ? { muted: (task.muted ?? []).filter((item) => item !== party) } : {}),
    ...(ids.length ? { remove: ids } : {}) };
}

// The task change that unlinks the chat: its party out of every role, its messages out of the task; null — nothing to do.
export function unlinkPartyChange(task, conversation) {
  let roles = null;
  for (const party of partiesOf(conversation)) {
    if (hasParty(task, party)) roles = { ...roles, ...removeParticipant({ ...task.roles, ...roles }, party) };
  }
  const ids = chatMessageIds(conversation, task);
  if (!roles && !ids.length) return null;
  return { op: 'update', ...(roles ? { roles } : {}), ...(ids.length ? { remove: ids } : {}) };
}

// «Вернуть» for a change of these: the roles it touched as they were, the messages it took out back in.
export function restoreChange(task, change) {
  const back = { op: 'update' };
  if (change.roles) back.roles = Object.fromEntries(Object.keys(change.roles).map((role) => [role, task.roles?.[role] ?? (LIST_ROLES.has(role) ? [] : null)]));
  if (change.remove?.length) back.add = change.remove;
  return back;
}
