// A contact joins a task as a plain participant from outside its card (owner, 2026-12-02: «+» in the line of
// interlocutors of a conversation with one task), with «Вернуть». Pure — the journal and the toast are given.
import { participants } from './participants.js';

// `task(id)` — the folded task as it is now; `save(id, change)` resolves to true once queued; `reachable` — there is a
// chat to answer the contact in, so the line gets their tile.
export async function joinTask({ taskId, party, name, reachable, task, save, notify }) {
  const current = task(taskId);
  if (!current || participants(current).some((item) => item.party === party)) return false;
  if (!await save(taskId, { op: 'update', roles: { members: [...(current.roles?.members ?? []), party] } })) return false;
  const undo = () => save(taskId, { op: 'update', roles: { members: (task(taskId)?.roles?.members ?? []).filter((item) => item !== party) } });
  notify(`В задаче «${current.title}»: ${name}${reachable ? '' : ' — переписки пока нет, в строке не появится'}`, { label: 'Вернуть', run: undo });
  return true;
}
