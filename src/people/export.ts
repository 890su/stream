// «Скачать мои данные» of the tasks app (CONCEPT.md §2.16): a table of tasks to read, the whole journal to move elsewhere, the files.
import type { JournalStore } from '../store/store.ts';
import type { JournalEvent } from '../contracts/validate.ts';
import { foldTasks } from '../tasks/fold.ts';
import { zip, type ZipFile } from './zip.ts';

const STATUS: Record<string, string> = { inbox: 'разобрать', todo: 'сделать', doing: 'в работе', waiting: 'ждёт', review: 'на проверке', deferred: 'отложено', done: 'готово', cancelled: 'отменено' };
// A cell for Excel: quoted, and never read as a formula.
const cell = (value: unknown) => { const text = String(value ?? ''); return `"${(/^[=+\-@]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`; };
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'application/pdf': 'pdf', 'text/plain': 'txt' };

export function* allEvents(store: JournalStore): Generator<JournalEvent> {
  let after: string | null = '1970-01-01T00:00:00.000Z';
  while (after) {
    const page: { events: JournalEvent[]; next_after: string | null } = store.eventsAfter(after, 500);
    yield* page.events;
    after = page.next_after;
  }
}

export function exportOf(store: JournalStore): Generator<Buffer> {
  const projects = new Map<string, string>();
  for (const event of store.triage.projectEvents()) {
    const title = (event.payload.data?.project as { title?: string } | undefined)?.title;
    if (title && event.payload.ref) projects.set(event.payload.ref.id, title);
  }
  const rows = foldTasks(store.triage.taskEvents()).map((task) => [task.title, STATUS[task.status] ?? task.status, task.due, task.project ? projects.get(task.project) : '', task.note, task.items.map((item) => `${item.done ? '✓' : '○'} ${item.text}`).join('\n'), task.created_at]);
  const table = [['Задача', 'Состояние', 'Срок', 'Проект', 'Описание', 'Пункты', 'Создана'], ...rows].map((row) => row.map(cell).join(';')).join('\r\n');
  const files: ZipFile[] = [
    { name: 'задачи.csv', bytes: () => Buffer.from(`﻿${table}\r\n`, 'utf8') },
    { name: 'журнал.json', bytes: () => Buffer.from(JSON.stringify([...allEvents(store)], null, 1), 'utf8') },
    ...store.mediaList().map((media) => ({ name: `файлы/${media.id}${EXT[media.mime.split(';')[0]!] ? `.${EXT[media.mime.split(';')[0]!]}` : ''}`, bytes: () => store.readMedia(media.id)!.bytes })),
  ];
  return zip(files);
}
