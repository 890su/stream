// Create and verify a single copy, or move it before removing its exact original.
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { googleConfig } from '../config.ts';
import { check } from '../contracts/validate.ts';
import { sourcePeople } from '../contacts/fold.ts';
import { HttpError } from '../server/errors.ts';
import type { ContactJob } from '../store/contact-queue.ts';
import { journalChange } from './contact-import.ts';
import { compareContact, readSource, recordSource, type ContactAccess } from './contact-sync.ts';
import { CONTACT_FIELDS, findCreated, type GoogleContact } from './people.ts';

const schema = JSON.parse(readFileSync(new URL('../../contracts/contact-account.schema.json', import.meta.url), 'utf8'));
export interface Operation { action: 'create' | 'move' | 'delete'; person: string; identity?: string; target?: string; confirm?: boolean }
const fields = Object.values(googleConfig.contact_fields);
const more = 'birthdays,calendarUrls,events,externalIds,genders,imClients,interests,locales,locations,nicknames,occupations,relations,sipAddresses,skills,urls,clientData';
const mask = CONTACT_FIELDS + ',' + more;
const marker = googleConfig.contact_marker;
const version = (contact: GoogleContact) => contact.metadata?.sources?.find((s) => s.type === 'CONTACT')?.etag;
const fail = (message: string): never => { throw new HttpError(409, message); };
const auth = (token: string) => ({ Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' });
const allowed = (deps: ContactAccess) => {
  if (!deps.writable || !deps.valid()) throw new HttpError(403, 'Нужен доступ к записи контактов в этом аккаунте');
};

// Preserve input fields and labels. Google generates output-only representations on each account.
function portable(contact: GoogleContact) {
  const values: Record<string, unknown> = {};
  for (const [field, entries] of Object.entries(contact)) {
    if (!mask.split(',').includes(field) || field === 'metadata' || !Array.isArray(entries)) continue;
    const items = entries.filter((e) => field !== 'clientData' || e.key !== marker).map((entry) => {
      const row = { ...entry };
      for (const k of Object.keys(row)) if (k === 'metadata' || k === 'canonicalForm' || k.startsWith('displayName')
        || k === 'phoneticFullName' || (k.startsWith('formatted') && k !== 'formattedValue')) delete row[k];
      return row;
    });
    if (items.length) values[field] = items;
  }
  return values;
}

export async function createCopy(job: ContactJob, deps: ContactAccess, original?: GoogleContact) {
  allowed(deps);
  const { person: id, account } = job;
  const service = deps.store.googleContacts;
  const queue = service.queue;
  const person = sourcePeople(deps.store.triage.contactEvents()).find((p) => p.id === id && p.status === 'active');
  if (!person || !job.marker) throw new HttpError(409, 'Проверьте карточку в Stream');
  const existing = service.copies(account).find((c) => c.personId === id && !c.deleted);
  if (existing) {
    if (job.sent) { queue.settle(job, fields, existing); return existing; }
    // A concurrent inbound match already attached an account. Do not send a duplicate create.
    if (!original) {
      queue.remove(account, id);
      return existing;
    }
    fail('В этом аккаунте уже есть копия');
  }
  let remote: GoogleContact;
  if (job.sent) {
    const found = await findCreated(deps.fetch, deps.token, marker, job.marker);
    if (!found) throw new HttpError(409, 'Google не подтвердил создание. Повторная отправка остановлена во избежание дубля');
    remote = found;
  } else {
    const data = original ? portable(original) : compareContact(person, { resourceName: '' }, []).push(fields);
    delete data.metadata;
    data.clientData = [...(data.clientData as object[] ?? []), { key: marker, value: job.marker }];
    const url = new URL('https://people.googleapis.com/v1/people:createContact');
    url.searchParams.set('personFields', mask);
    url.searchParams.set('sources', 'READ_SOURCE_TYPE_CONTACT');
    queue.put({ ...job, sent: true, sentRevision: job.revision });
    const result = await deps.fetch(url, { method: 'POST', headers: auth(deps.token), body: JSON.stringify(data) });
    if (!result.ok) {
      if ([400,401,403,429].includes(result.status)) {
        const latest = queue.get(account, id);
        if (latest) queue.put({ ...latest, sent: false });
      }
      fail('Google не подтвердил создание контакта');
    }
    remote = await result.json() as GoogleContact;
  }
  const copy = recordSource(account, id, remote, fields, deps);
  queue.settle(job, fields, copy);
  return copy;
}

export async function accountOperation(input: Operation, email: string, deps: ContactAccess, target?: ContactAccess) {
  check(input, schema, 'account');
  allowed(deps);
  const { person, action, identity, target: destination } = input;
  const service = deps.store.googleContacts;
  const queue = service.queue;
  const create = async (account: string, access: ContactAccess, original?: GoogleContact) => {
    allowed(access);
    if (service.copies(account).some((c) => c.personId === person && !c.deleted)) fail('В этом аккаунте контакт уже есть');
    if (!sourcePeople(deps.store.triage.contactEvents()).some((p) => p.id === person && p.status === 'active')) fail('Контакт не найден');
    const pending = queue.get(account, person);
    if (pending && (!pending.marker || original)) fail('Сначала завершите синхронизацию этого контакта');
    const job = pending ?? queue.create(account, person);
    try { return await createCopy(job, access, original); }
    catch (error) {
      // A refused move must never be rescheduled as a different operation.
      if (original && !queue.get(account, person)?.sent) queue.remove(account, person);
      throw error;
    }
  };
  if (action === 'create') {
    await create(email, deps);
    return { ok: true };
  }
  if (!identity || input.confirm !== true) throw new HttpError(400, 'Подтвердите действие с этой копией');
  if (queue.get(email, person)) fail('Сначала дождитесь синхронизации или устраните расхождение');
  const source = await readSource({ person, identity }, email, deps, mask + ',photos,memberships');
  if (source.copy.etag !== version(source.remote)) fail('Контакт изменился. Обновите аккаунт и проверьте карточку');
  if (action === 'move') {
    if (!target || !destination || destination === email) throw new HttpError(400, 'Выберите другой аккаунт');
    const remote = source.remote as GoogleContact & { photos?: { default?: boolean }[]; memberships?: { contactGroupMembership?: { contactGroupResourceName?: string } }[] };
    if (remote.photos?.some((p) => !p.default) || remote.memberships?.some((m) =>
      !['contactGroups/myContacts','contactGroups/all'].includes(m.contactGroupMembership?.contactGroupResourceName ?? ''))) {
      fail('У контакта есть фото или группы. Создайте копию и перенесите эти данные вручную');
    }
    const made = await create(destination, target, remote);
    const verified = await readSource({ person, identity: made.identity }, destination, target, mask);
    if (!isDeepStrictEqual(portable(remote), portable(verified.remote))) fail('Копии отличаются. Оригинал сохранён');
    const fresh = await readSource({ person, identity }, email, deps);
    if (!target.valid() || version(fresh.remote) !== version(remote)) fail('Исходные данные изменились. Сохранены обе копии');
  }
  allowed(deps);
  if (queue.get(email, person)) fail('Есть новая правка. Исходная копия сохранена');
  const removed = await deps.fetch(source.url.origin + source.url.pathname + ':deleteContact', { method: 'DELETE', headers: auth(deps.token) });
  if (!removed.ok) fail('Google не подтвердил удаление. Обновите список аккаунтов');
  const now = new Date().toISOString();
  const copy = { ...source.copy, deleted: true };
  const event = journalChange(person, {}, email, copy, false, now);
  for (const saved of deps.store.importGoogleContacts(email, null, now, [copy], [event])) deps.publish(saved);
  return { ok: true };
}
