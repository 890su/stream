// Validate a manual contact decision in the write transaction, after event-id deduplication.
import { captureConfig } from '../config.ts';
import { foldPeople } from '../contacts/fold.ts';
import { HttpError } from '../server/errors.ts';
import type { JournalEvent } from './validate.ts';
// @ts-expect-error Pure contact rules are shared with the buildless browser application.
import { decisions, privateKey } from '../../web/contactlinks.js';

interface Decision { id: string; owner: string; action: string; chat?: string; other?: string }

export function checkContactLink(event: JournalEvent, directory: () => JournalEvent[], get: (id: string) => JournalEvent | undefined): void {
  if (event.kind !== 'contact_change') return;
  const change = event.payload.data?.contact as { op: string; link?: Record<string, string> };
  if (!change.link) return;
  const link = change.link;
  const fields = captureConfig.contact_links[link.action!];
  if (event.source !== 'app' || event.author !== 'me' || change.op !== 'update' || Object.keys(change).length !== 2
    || !Array.isArray(fields) || Object.keys(link).length !== fields.length + 1 || fields.some((key) => !link[key])) {
    throw new HttpError(400, 'Измените связь отдельным действием владельца');
  }
  const owner = event.payload.ref!.id;
  const events = directory();
  const links: Decision[] = decisions(events);
  if (link.action === 'undo') {
    if (!links.some((item) => item.id === link.target && item.owner === owner)) throw new HttpError(409, 'Это действие уже отменено или относится к другому контакту');
    return;
  }
  const people = foldPeople(events);
  const known = (id: string) => people.some((person) => person.id === id && person.status === 'active');
  if (owner === link.other || !known(owner) || (link.other && !known(link.other))) {
    throw new HttpError(409, 'Проверьте контакты. Карточка отсутствует или уже объединена');
  }
  if (link.action === 'bind') {
    if (privateKey(get(link.message!)) !== link.chat) throw new HttpError(400, 'Выберите существующий личный чат');
    if (links.some((item) => item.chat === link.chat)) throw new HttpError(409, 'Сначала отвяжите чат от контакта');
  }
}
