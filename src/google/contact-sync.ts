// Compare one saved Google source with Stream and apply only owner-selected fields with a fresh version.
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { captureConfig, googleConfig } from '../config.ts';
import { sourcePeople, type Person } from '../contacts/fold.ts';
import { check, validateEvent, type JournalEvent } from '../contracts/validate.ts';
import { HttpError } from '../server/errors.ts';
import type { GoogleCopy } from '../store/google-contacts.ts';
import type { JournalStore } from '../store/store.ts';
import type { Fetch } from './oauth.ts';
import { fieldsOf, remoteCopy, journalChange } from './contact-import.ts';
import { CONTACT_FIELDS, type GoogleContact } from './people.ts';
// @ts-expect-error The same contact projection is used in the PWA.
import { jobsOf, nameParts } from '../../web/contactlinks.js';

const schema = JSON.parse(readFileSync(new URL('../../contracts/contact-sync.schema.json', import.meta.url), 'utf8'));
const labels = captureConfig.contact_sync;
interface Input { person: string; identity: string; telegram: string[]; action: 'review' | 'push' | 'pull'; fields: string[]; version?: string }
type Job = { name?: string; title?: string };
type Row = { key: string; title: string; local: string[]; remote: string[] };
const conflict = () => new HttpError(409, 'Карточка изменилась. Сравните с Google ещё раз');
const unique = (values: string[]) => [...new Set(values.filter(Boolean))].sort();
const jobs = (items: Job[]) => items.map((j) => [j.name ?? '', j.title ?? ''].join(' — '));
const telegramKey = (key?: string) => key?.trim().toLowerCase() === 'telegram';

export function compareContact(person: Person, remote: GoogleContact, telegram: string[]) {
  const localName = nameParts(person);
  const localJobs: Job[] = jobsOf(person);
  const google = fieldsOf(remote);
  const name = remote.names?.[0];
  const given = name?.givenName ?? '', family = name?.familyName ?? '';
  const googleName = google.name ?? [given, family].filter(Boolean).join(' ');
  const remoteJobs = (remote.organizations ?? []).map(({ name, title }) => ({ name: name ?? '', title: title ?? '' }));
  const ids = unique([...person.telegram, ...telegram]);
  const rows: Row[] = [];
  function diff(key: string, local: string[], other: string[]) {
    if (JSON.stringify(local) !== JSON.stringify(other)) rows.push({ key, title: labels[key]!, local, remote: other });
  }
  if (person.profile?.given !== undefined || person.profile?.family !== undefined || person.name !== googleName || family) {
    diff('names', [localName.given, localName.family], [given || (!family ? googleName : ''), family]);
  }
  diff('organizations', jobs(localJobs), jobs(remoteJobs));
  diff('userDefined', ids, unique(google.telegram ?? []));
  diff('phoneNumbers', unique(person.phones), google.phones ?? []);
  diff('emailAddresses', unique(person.emails), google.emails ?? []);
  diff('biographies', [person.note], [google.note ?? '']);
  diff('addresses', unique(person.addresses), google.addresses ?? []);
  const version = createHash('sha256').update(JSON.stringify([person.id, remote.resourceName, remote.metadata?.sources, rows])).digest('hex');
  function push(fields: string[]) {
    const patch: Record<string, unknown> = { metadata: { sources: remote.metadata?.sources?.filter((s) => s.type === 'CONTACT') } };
    const { displayName: _, ...original } = name ?? {};
    if (fields.includes('names')) {
      if (family && !localName.family && person.name === googleName && person.profile?.given === undefined) {
        throw new HttpError(409, 'В Google имя и фамилия уже разделены. Перенесите их в Stream или измените имя в карточке.');
      }
      patch.names = [{ ...original, givenName: localName.given, familyName: localName.family }];
    }
    if (fields.includes('organizations')) patch.organizations = localJobs.map((job, i) => ({
      ...(remote.organizations?.find((org) => org.name === job.name) ?? (localJobs.length === remoteJobs.length ? remote.organizations?.[i] : {})),
      name: job.name ?? '', title: job.title ?? '',
    }));
    if (fields.includes('userDefined')) patch.userDefined = [
      ...(remote.userDefined ?? []),
      ...ids.filter((id) => !remote.userDefined?.some((item) => telegramKey(item.key) && item.value?.trim() === id))
        .map((value) => ({ key: 'Telegram', value })),
    ];
    if (fields.includes('phoneNumbers')) patch.phoneNumbers = person.phones.map((value) =>
      remote.phoneNumbers?.find((item) => [item.value, item.canonicalForm].includes(value)) ?? { value });
    if (fields.includes('emailAddresses')) patch.emailAddresses = person.emails.map((value) =>
      remote.emailAddresses?.find((item) => item.value?.toLowerCase() === value.toLowerCase()) ?? { value });
    if (fields.includes('biographies')) patch.biographies = person.note ? [{ value: person.note, contentType: 'TEXT_PLAIN' }] : [];
    if (fields.includes('addresses')) patch.addresses = person.addresses.map((formattedValue) =>
      remote.addresses?.find((item) => item.formattedValue === formattedValue) ?? { formattedValue });
    return patch;
  }
  function pull(fields: string[]): JournalEvent {
    const profile: Record<string, unknown> = {};
    const change: Record<string, unknown> = { op: 'update' };
    if (fields.includes('names')) {
      if (!googleName) throw new HttpError(400, 'В Google не указано имя');
      change.name = googleName;
      Object.assign(profile, { given: given || (!family ? googleName : ''), family });
    }
    if (fields.includes('organizations')) profile.organizations = remoteJobs;
    if (Object.keys(profile).length) change.profile = profile;
    if (fields.includes('userDefined')) change.telegram = google.telegram;
    if (fields.includes('phoneNumbers')) change.phones = google.phones;
    if (fields.includes('emailAddresses')) {
      change.emails = google.emails;
      change.email_labels = Object.fromEntries(Object.entries(person.emailLabels ?? {}).filter(([email]) => google.emails?.includes(email)));
    }
    if (fields.includes('biographies')) change.note = google.note;
    if (fields.includes('addresses')) change.addresses = google.addresses;
    const event = { id: randomUUID(), schema_version: 1, source: 'app', author: 'me', ts: new Date().toISOString(),
      kind: 'contact_change', payload: { ref: { type: 'person', id: person.id }, data: { contact: change } } };
    validateEvent(event);
    return event;
  }
  return { rows, version, push, pull };
}

// Store the mutation response without advancing the account's incremental read cursor.
export function recordSource(account: string, person: string, remote: GoogleContact, fields: string[], deps: ContactAccess, before?: GoogleCopy) {
  const sources = remote.metadata?.sources?.filter((s) => s.type === 'CONTACT') ?? [];
  const source = sources[0];
  if (!deps.valid() || remote.metadata?.deleted || !/^people\/[\w-]+$/.test(remote.resourceName)
    || sources.length !== 1 || !source?.id || !source.etag || (before && (before.resourceName !== remote.resourceName
      || (before.identity !== before.resourceName && before.identity !== source.id)))) throw conflict();
  const copy = remoteCopy(remote, before?.identity ?? source.id, person);
  copy.duplicates = before?.duplicates ?? [];
  copy.managed = unique([...(before?.managed ?? []), ...fields]);
  if (before) {
    // The full poll must still see independent changes to untouched fields.
    for (const [key, field] of Object.entries(googleConfig.contact_fields)) if (!fields.includes(field)) {
      if (key === 'organizations') copy.organizations = before.organizations;
      else {
        const k = key as keyof GoogleCopy['fields'];
        Object.assign(copy.fields, { [key]: before.fields[k] });
        if (key === 'name') { copy.given = before.given; copy.family = before.family; }
      }
    }
  }
  const now = new Date().toISOString();
  const changed = !before || before.given !== copy.given || before.family !== copy.family || JSON.stringify(before.organizations) !== JSON.stringify(copy.organizations);
  const events = changed ? [journalChange(person, {}, account, copy, false, now)] : [];
  for (const event of deps.store.importGoogleContacts(account, null, now, [copy], events)) deps.publish(event);
  return copy;
}

export interface ContactAccess {
  store: JournalStore; fetch: Fetch; token: string; writable: boolean; valid: () => boolean; publish: (e: JournalEvent) => void;
}
export async function readSource(input: Pick<Input, 'person' | 'identity'>, email: string, deps: ContactAccess, mask = CONTACT_FIELDS) {
  const copy = deps.store.googleContacts.copies(email).find((c) => c.identity === input.identity && c.personId === input.person && !c.deleted);
  if (!copy || !/^people\/[\w-]+$/.test(copy.resourceName)) throw new HttpError(404, 'Исходная карточка Google не найдена');
  const url = new URL('https://people.googleapis.com/v1/' + copy.resourceName);
  url.searchParams.set('personFields', mask);
  url.searchParams.set('sources', 'READ_SOURCE_TYPE_CONTACT');
  const headers = { Authorization: 'Bearer ' + deps.token, 'Content-Type': 'application/json' };
  const response = await deps.fetch(url, { headers });
  if (!response.ok) throw new HttpError(409, 'Не удалось прочитать контакт. Обновите аккаунт на экране «Система»');
  const remote = await response.json() as GoogleContact;
  const sources = remote.metadata?.sources?.filter((s) => s.type === 'CONTACT') ?? [];
  if (!deps.valid() || remote.resourceName !== copy.resourceName || remote.metadata?.deleted || sources.length !== 1
    || !sources[0]?.etag || (copy.identity !== copy.resourceName && sources[0].id !== copy.identity)) throw conflict();
  const person = sourcePeople(deps.store.triage.contactEvents()).find((p) => p.id === input.person && p.status === 'active');
  if (!person) throw conflict();
  return { copy, remote, person, url, headers };
}

export async function syncContact(input: Input, email: string, deps: ContactAccess) {
  check(input, schema, 'contact_sync');
  const { copy, remote, person, url, headers } = await readSource(input, email, deps);
  const review = compareContact(person, remote, input.telegram);
  if (input.action === 'review') return { version: review.version, rows: review.rows, writable: deps.writable };
  const fields = [...new Set(input.fields)];
  if (review.version !== input.version || !fields.length || fields.some((key) => !review.rows.some((row) => row.key === key))) throw conflict();
  const queue = deps.store.googleContacts.queue;
  const job = queue.get(email, person.id);
  let current = remote;
  if (input.action === 'pull') {
    deps.publish(deps.store.appendEvent(review.pull(fields), true).event);
  } else {
    if (!deps.writable) throw new HttpError(403, 'Разрешите запись в Google Контакты на экране «Система»');
    const target = new URL(url.origin + url.pathname + ':updateContact');
    target.searchParams.set('updatePersonFields', fields.join(','));
    target.searchParams.set('personFields', CONTACT_FIELDS);
    target.searchParams.set('sources', 'READ_SOURCE_TYPE_CONTACT');
    const saved = await deps.fetch(target, { method: 'PATCH', headers, body: JSON.stringify(review.push(fields)) });
    if (saved.status === 400 || saved.status === 409 || saved.status === 412) throw conflict();
    if (!saved.ok) throw new HttpError(409, 'Не удалось записать контакт. Проверьте доступ Google на экране «Система»');
    current = await saved.json() as GoogleContact;
  }
  const updated = recordSource(email, person.id, current, fields, deps, copy);
  if (job?.identity === copy.identity) queue.settle(job, fields, updated);
  return { ok: true };
}
