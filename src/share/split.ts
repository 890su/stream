// A person's change of a task given to them (CONCEPT.md §2.16), taken apart by web/sharefields.js: what goes into the keeper's journal in
// the person's name and what stays in their own. Throws when the change is not theirs to make. Pure.
import { HttpError } from '../server/errors.ts';
import { isMoney, reportAuthor, REGISTRY_TYPES, userAuthor, userParty } from './view.ts';
// @ts-expect-error One table for both sides.
import { SHARE_FIELDS, PERSON_STATUSES, REFUSED_WORDS, PROJECT_FIELDS } from '../../web/sharefields.js';

type Any = Record<string, any>;
const refuse = (text: string): never => { throw new HttpError(403, text); };

// `types` — the keeper's types of work lines, `own` — the person's: a type only the person has goes along as a word.
export function splitChange({ change, task, user, types, own }: { change: Any; task: Any; user: string; types: Any[]; own: Any[] }): { shared: Any | null; personal: Any | null } {
  const person = task.share?.people.find((item: Any) => item.user === user);
  if (!person || !['offered', 'accepted'].includes(person.state)) throw new HttpError(410, 'Задача больше не у вас');
  const shared: Any = {};
  const personal: Any = {};
  for (const [key, value] of Object.entries(change)) {
    const rule = (SHARE_FIELDS as Record<string, { write: string }>)[key];
    if (!rule || rule.write === 'no') refuse(`Изменить ${(REFUSED_WORDS as Record<string, string>)[key] ?? 'это'} может тот, кто поручил задачу`);
    else if (rule.write === 'own') personal[key] = value;
    else if (rule.write === 'shared') shared[key] = value;
  }
  if (change.roles?.executors && !(change.roles.executors as string[]).every((party) => party === 'me')) refuse('Поручить другому может тот, кто поручил задачу вам');

  if (shared.status !== undefined) {
    if (shared.status === 'cancelled') refuse('Отменить может тот, кто поручил задачу. Вы можете отказаться от неё');
    if (!PERSON_STATUSES.includes(shared.status)) delete shared.status; // «Входящие», «отложено» — a place in one's own lists
    // Under the keeper's control the work is shown for checking, not closed.
    else if (shared.status === 'done' && task.roles?.controller === 'me') shared.status = 'review';
  }
  const mine = userParty(user);
  normalizeWork(shared, { task, user, types, own });

  const answer = (change.share_set ?? []) as Any[];
  delete shared.share_set;
  if (answer.length && (answer.length > 1 || answer[0]!.user !== user || !['accepted', 'declined'].includes(answer[0]!.state))) refuse('Ответить можно только за себя');
  if (answer[0]?.state === 'declined') {
    const said = { user, state: 'declined', ...(answer[0].reason ? { reason: String(answer[0].reason) } : {}) };
    // Given to several: the others keep it; it goes back to the keeper only when nobody is left.
    const left = (task.share.people as Any[]).filter((item) => item.user !== user && ['offered', 'accepted'].includes(item.state));
    if (task.share.mode !== 'one' && left.length) {
      const executors = ((task.roles?.executors ?? []) as string[]).filter((party) => party !== mine);
      return { shared: { share_set: [said], roles: { executors } }, personal: null };
    }
    // The work goes back to the keeper, into their «Входящие».
    return { shared: { share_set: [{ user, state: 'declined', ...(answer[0].reason ? { reason: String(answer[0].reason) } : {}) }], roles: { executors: ['me'], controller: null }, status: 'inbox' }, personal: null };
  }
  // Taking it up in any way — a day, an item, a line of work — is accepting it.
  if (person.state === 'offered' && (answer.length || Object.keys(shared).length || Object.keys(personal).length)) shared.share_set = [{ user, state: 'accepted' }];
  return { shared: Object.keys(shared).length ? shared : null, personal: Object.keys(personal).length ? personal : null };
}

// Lines of work and the report a person writes into the keeper's task: their own lines only, signed by them; a type only they have goes
// as a word; the keeper's sums they do not see are put back rather than lost (`money` — they see them: nothing to put back).
function normalizeWork(shared: Any, { task, user, types, own, money = false }: { task: Any; user: string; types: Any[]; own: Any[]; money?: boolean }): void {
  const mine = userParty(user);
  const lineOf = (id: string) => (task.works ?? []).find((line: Any) => line.id === id);
  if (shared.works_set) shared.works_set = shared.works_set.map((line: Any) => {
    const known = lineOf(line.id);
    if (known && known.by !== mine) refuse('Эту строку работ записал другой человек');
    const { by: _by, type_name: named, ...rest } = line;
    const foreign = line.type && !REGISTRY_TYPES.has(line.type) && !types.some((type) => type.id === line.type);
    const name = foreign ? own.find((type) => type.id === line.type)?.title : line.type ? undefined : named;
    return { ...rest, ...(foreign ? { type: null } : {}), ...(name ? { type_name: String(name).slice(0, 60) } : {}), by: mine };
  });
  if (shared.works_remove) {
    shared.works_remove = shared.works_remove.filter((id: string) => lineOf(id));
    if (shared.works_remove.some((id: string) => lineOf(id).by !== mine)) refuse('Эту строку работ записал другой человек');
    if (!shared.works_remove.length) delete shared.works_remove;
  }
  if (shared.report && !money) {
    // The keeper's amounts are not seen by the person, so they are put back rather than lost.
    const kept = Object.entries(task.report ?? {}).filter(([key]) => isMoney(key) && reportAuthor(task, key) !== userAuthor(user));
    shared.report = { ...shared.report, ...Object.fromEntries(kept) };
  }
}

const DROPPED = new Set(Object.entries(SHARE_FIELDS as Record<string, { write: string }>).filter(([, rule]) => rule.write === 'drop').map(([key]) => key));
// A member's change of a task of the project (members.ts): by PROJECT_FIELDS; the executors are translated into the keeper's journal —
// oneself is `user:<id>`, the keeper (`user:<keeper>` for the person) is `me` there. `members` — the users of the project.
export function splitProjectChange({ change, task, user, keeper, access, members, types, own }: { change: Any; task: Any; user: string; keeper: string;
  access: { sees: 'all' | 'own'; executor: boolean; money: boolean }; members: string[]; types: Any[]; own: Any[] }): { shared: Any | null; personal: Any | null } {
  const shared: Any = {};
  const personal: Any = {};
  const all = access.sees === 'all';
  const maker = all || task.createdBy === userAuthor(user);
  for (const [key, value] of Object.entries(change)) {
    const rule = (PROJECT_FIELDS as Record<string, string>)[key];
    if (!rule) { if (DROPPED.has(key)) continue; refuse(`Изменить ${(REFUSED_WORDS as Record<string, string>)[key] ?? 'это'} может тот, кто ведёт проект`); }
    if (rule === 'own') { personal[key] = value; continue; }
    if (rule === 'maker' && !maker) refuse(`Изменить ${(REFUSED_WORDS as Record<string, string>)[key] ?? 'это'} может тот, кто ведёт проект`);
    if (rule === 'all' && !all) refuse('Переносить задачи между колонками может участник со всеми задачами');
    if (rule === 'doer' && !all && !access.executor) refuse('Это меняет исполнитель задачи');
    if (rule !== 'roles') shared[key] = value;
  }
  const executors = change.roles?.executors as string[] | undefined;
  if (change.roles && Object.keys(change.roles).some((key) => key !== 'executors')) refuse('Роли задачи меняет тот, кто ведёт проект');
  if (executors) {
    const mine = userParty(user);
    const mapped = executors.map((party) => (party === 'me' ? mine : party === userParty(keeper) ? 'me' : party));
    if (!all && !(mapped.length === 1 && mapped[0] === mine)) refuse('Поручить другому может участник со всеми задачами');
    if (mapped.some((party) => party !== 'me' && !members.map(userParty).includes(party))) refuse('Исполнителем может быть только участник проекта');
    shared.roles = { executors: mapped };
  }
  if (shared.status !== undefined) {
    if (shared.status === 'cancelled') refuse('Отменить задачу может тот, кто ведёт проект');
    if (!PERSON_STATUSES.includes(shared.status)) delete shared.status;
  }
  normalizeWork(shared, { task, user, types, own, money: access.money });
  return { shared: Object.keys(shared).length ? shared : null, personal: Object.keys(personal).length ? personal : null };
}
