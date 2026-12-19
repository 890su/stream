// What to tell whom about a given task (CONCEPT.md §2.16), from the task before and after one event. Nobody is told of what they did
// themselves; the client's data never go into a notification. Pure.
import { dueDayOf } from '../tasks/zones.ts';

// `tag` — what it replaces on the screen (the task's own by default); `urgent` — the person chose its time: it does not wait for the morning.
// `chat` — a conversation's key instead of a task (src/push/chatnotices.ts); `badge` — the count on the app's icon.
export interface Notice { to: string; title: string; body: string; task?: string; chat?: string; badge?: number; tag?: string; urgent?: boolean }
type Any = Record<string, any>;
type NameOf = (user: string) => string;
const short = (text: string, size = 140) => (text.length > size ? `${text.slice(0, size - 1)}…` : text);

// `actor` — a user id, or null for the system (the order bot, the AI).
export function taskNotices({ before, after, actor, keeper, nameOf, zoneOf }: { before: Any | null; after: Any; actor: string | null; keeper: string; nameOf: NameOf; zoneOf?: (user: string) => string }): Notice[] {
  const notices: Notice[] = [];
  const tell = (to: string, title: string, body: string = after.title) => { if (to !== actor) notices.push({ to, title, body: short(body), task: after.id }); };
  const was = new Map<string, string>((before?.share?.people ?? []).map((item: Any) => [item.user, item.state]));
  const people = (after.share?.people ?? []) as Any[];
  for (const person of people) {
    const previous = was.get(person.user);
    if (person.state === previous) continue;
    const name = nameOf(person.user);
    if (person.state === 'offered') tell(person.user, `${nameOf(keeper)}: новая задача`);
    // «Кто первый»: the others are told who took it (the reason the server wrote, hub.ts).
    if (person.state === 'revoked' && previous) tell(person.user, person.reason ? `Задачу ${person.reason}` : 'Задачу забрали');
    if (person.state === 'accepted') tell(keeper, `${name}: принято`);
    if (person.state === 'declined') tell(keeper, `${name}: отказ`, person.reason ? `${after.title} — ${person.reason}` : after.title);
  }
  const holders = people.filter((item) => item.state === 'accepted' && was.get(item.user) === 'accepted').map((item) => item.user as string);
  if (!before || !holders.length) return notices;
  const all = (title: string) => { for (const user of holders) tell(user, title); };
  if (after.status !== before.status) {
    const by = actor && actor !== keeper ? `${nameOf(actor)}: ` : '';
    if (after.status === 'review') tell(keeper, `${by}на проверке`);
    else if (after.status === 'done') { tell(keeper, `${by}готово`); all(before.status === 'review' ? 'Работа принята' : 'Задача закрыта'); }
    else if (after.status === 'cancelled') all(after.trashed ? 'Задачу убрали' : 'Задача отменена');
    else if (['review', 'done', 'cancelled'].includes(before.status)) { tell(keeper, `${by}снова в работе`); all('Вернули в работу'); }
  }
  if ((after.due ?? null) !== (before.due ?? null)) for (const user of holders) tell(user, after.due ? `Новый срок: ${dueDayOf(after.due, zoneOf?.(user))?.slice(5).split('-').reverse().join('.')}` : 'Срок снят');
  return notices;
}

export function commentNotices({ text, media, task, actor, keeper, nameOf }: { text: string; media: boolean; task: Any; actor: string; keeper: string; nameOf: NameOf }): Notice[] {
  const people = ((task.share?.people ?? []) as Any[]).filter((item) => ['offered', 'accepted'].includes(item.state)).map((item) => item.user as string);
  return [keeper, ...people].filter((user) => user !== actor)
    .map((to) => ({ to, title: `${nameOf(actor)} · ${short(task.title, 60)}`, body: short(text.trim() || (media ? 'Фото или файл' : 'Комментарий')), task: task.id }));
}
