// Matches Google contact copies to people and prepares append-only directory updates.
import { randomUUID } from 'node:crypto';
import type { JournalEvent } from '../contracts/validate.ts';
import type { Person } from '../contacts/fold.ts';
import { googleConfig } from '../config.ts';
import { phoneNumber } from '../tasks/parties.ts';
import type { ContactFields, GoogleCopy } from '../store/google-contacts.ts';
import type { ContactChanges, GoogleContact } from './people.ts';

const FIELDS = ['name', 'phones', 'emails', 'addresses', 'telegram', 'note'] as const;
type Field = typeof FIELDS[number];
type Pending = (id: string, key: string) => boolean;
type SavedCopy = GoogleCopy & { account: string };
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const clean = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const unique = (values: string[]) => [...new Set(values.filter(Boolean))].sort();
const phonePoint = (raw: string) => {
  const number = phoneNumber(raw);
  return number.replace('+', '').length >= 5 ? number : '';
};
function sameValue(key: Field, a: unknown, b: unknown) {
  const cleanList = (raw: unknown) => Array.isArray(raw)
    ? unique(raw.map((v) => key === 'phones' ? phoneNumber(v) || v : key === 'emails' ? v.toLowerCase() : v)) : raw;
  return equal(cleanList(a), cleanList(b));
}
const nameKey = (name: string) => name.toLocaleLowerCase('ru').replace(/\s+/g, ' ').trim();

export function fieldsOf(contact: GoogleContact): ContactFields {
  const name = clean(contact.names?.find(({ displayName }) => displayName)?.displayName, 120).replace(/[\r\n]+/g, ' ');
  return {
    ...(name ? { name } : {}),
    phones: unique((contact.phoneNumbers ?? []).map(({ canonicalForm, value }) => clean(canonicalForm || value, 200))),
    emails: unique((contact.emailAddresses ?? []).map(({ value }) => clean(value, 200).toLowerCase())),
    addresses: unique((contact.addresses ?? []).map(({ formattedValue }) => clean(formattedValue, 200))),
    telegram: unique((contact.userDefined ?? []).filter(({ key }) => key?.toLowerCase() === 'telegram').map(({ value }) => clean(value, 200))),
    note: clean(contact.biographies?.find(({ value }) => value)?.value, 1000),
  };
}

const points = (fields: ContactFields) => [
  ...(fields.phones ?? []).map(phonePoint).filter(Boolean).map((value) => `tel:${value}`),
  ...(fields.emails ?? []).map((value) => value.trim().toLowerCase()).filter(Boolean).map((value) => `email:${value}`),
];

function manualFields(events: JournalEvent[]) {
  const result = new Map<string, Set<Field>>();
  for (const event of events) {
    if (event.source === 'google_contacts' || event.kind !== 'contact_change') continue;
    const change = event.payload.data?.contact as ContactFields & { op?: string } | undefined;
    if (!change || !event.payload.ref) continue;
    const fields = result.get(event.payload.ref.id) ?? new Set<Field>();
    for (const key of FIELDS) {
      if (change[key] !== undefined && (change.op === 'update' || change[key]?.length)) fields.add(key);
    }
    result.set(event.payload.ref.id, fields);
  }
  return result;
}

export function journalChange(id: string, data: ContactFields, account: string, copy: GoogleCopy, create: boolean, now: string): JournalEvent {
  return {
    id: randomUUID(), schema_version: 1, source: 'google_contacts', author: 'system', ts: now, kind: 'contact_change',
    payload: { ref: { type: 'person', id }, data: { contact: {
      op: create ? 'create' : 'update', ...data,
      google: { account, identity: copy.identity, ...(copy.given || copy.family ? { given: copy.given, family: copy.family } : {}), deleted: copy.deleted, duplicates: copy.duplicates ?? [], organizations: copy.organizations ?? [] },
    } } },
  };
}

export function remoteCopy(contact: GoogleContact, identity: string, personId: string): GoogleCopy {
  const organizations = (contact.organizations ?? []).map(({ name, title }) => ({ name: clean(name, 200), title: clean(title, 200) }))
    .filter(({ name, title }) => name || title);
  return { identity, resourceName: contact.resourceName, personId, fields: fieldsOf(contact), deleted: false,
    etag: contact.metadata?.sources?.find(({ type }) => type === 'CONTACT')?.etag ?? contact.etag,
    given: clean(contact.names?.[0]?.givenName, 120), family: clean(contact.names?.[0]?.familyName, 120), organizations };
}

export function planGoogleImport(account: string, changes: ContactChanges, existing: Person[], copies: SavedCopy[], events: JournalEvent[], now: string, pending: Pending = () => false) {
  const people = new Map(existing.filter(({ status }) => status !== 'deleted').map((person) => [person.id, { ...person }]));
  const manual = manualFields(events);
  const byPoint = new Map<string, Set<string>>();
  const byName = new Map<string, Set<string>>();
  const saved = new Map(copies.filter((copy) => copy.account === account).map((copy) => [copy.identity, copy]));
  const byResource = new Map([...saved.values()].map((copy) => [copy.resourceName, copy.identity]));
  const byPerson = new Map<string, SavedCopy[]>();
  const index = (map: Map<string, Set<string>>, key: string, id: string, remove = false) => {
    const ids = map.get(key) ?? new Set<string>();
    if (remove) ids.delete(id); else ids.add(id);
    map.set(key, ids);
  };
  const indexPerson = (person: Person, remove = false) => {
    for (const key of points(person)) index(byPoint, key, person.id, remove);
    index(byName, nameKey(person.name), person.id, remove);
  };
  for (const person of people.values()) indexPerson(person);
  for (const copy of copies) {
    if (copy.personId) byPerson.set(copy.personId, [...(byPerson.get(copy.personId) ?? []), copy]);
  }
  const incoming = new Map<string, GoogleContact>();
  for (const contact of changes.contacts) {
    const sourceId = contact.metadata?.sources?.find(({ type }) => type === 'CONTACT')?.id;
    const aliases = [contact.resourceName, ...(contact.metadata?.previousResourceNames ?? [])];
    const known = aliases.map((resourceName) => byResource.get(resourceName)).find(Boolean);
    const identity = (known || sourceId || contact.resourceName).slice(0, 300);
    incoming.set(identity, contact);
  }
  if (changes.full) for (const copy of saved.values()) {
    if (!incoming.has(copy.identity) && !copy.deleted) incoming.set(copy.identity, { resourceName: copy.resourceName, metadata: { deleted: true } });
  }
  const updates: GoogleCopy[] = [];
  const journal: JournalEvent[] = [];
  for (const [identity, contact] of incoming) {
    const previous = saved.get(identity);
    const deleted = contact.metadata?.deleted === true;
    if (deleted) {
      if (!previous || previous.deleted) continue;
      const { account: _, ...copy } = previous;
      updates.push({ ...copy, deleted: true });
      if (copy.personId) journal.push(journalChange(copy.personId, {}, account, { ...copy, deleted: true }, false, now));
      continue;
    }
    const fields = fieldsOf(contact);
    const matching = new Set(points(fields).flatMap((point) => [...(byPoint.get(point) ?? [])]));
    const match = matching.size === 1 ? [...matching][0]! : null;
    const otherInAccount = match && byPerson.get(match)?.some((copy) => copy.account === account && !copy.deleted);
    const personId = previous?.personId ?? (match && !otherInAccount ? match : null) ?? randomUUID();
    const person = people.get(personId);
    const isNew = !previous && !person;
    const sameName = fields.name ? [...(byName.get(nameKey(fields.name)) ?? [])] : [];
    const duplicates = previous?.duplicates ?? (isNew ? unique([...matching, ...sameName]) : []);
    const copy: GoogleCopy = { ...remoteCopy(contact, identity, personId), duplicates, managed: previous?.managed };
    const organizations = copy.organizations!;
    const siblings = byPerson.get(personId) ?? [];
    const accepted: ContactFields & { profile?: Person['profile'] } = {};
    if (person) {
      for (const key of FIELDS) {
        const next = fields[key];
        const field = googleConfig.contact_fields[key]!;
        if (pending(personId, field) || next === undefined || sameValue(key, next, person[key])) continue;
        const shared = previous?.managed?.includes(field) && sameValue(key, person[key], previous.fields[key]);
        if (manual.get(personId)?.has(key) && !shared) continue;
        const otherValue = siblings.some((item) => item.account !== account && !item.deleted && item.fields[key]?.length
          && !sameValue(key, item.fields[key], next) && !sameValue(key, item.fields[key], previous?.fields[key]));
        if ((!person[key].length || sameValue(key, person[key], previous?.fields[key])) && !otherValue) Object.assign(accepted, { [key]: next });
      }
    }
    if (person?.profile && previous) {
      const profile: NonNullable<Person['profile']> = {};
      if (!pending(personId, 'names') && previous.managed?.includes('names') && (accepted.name || person.name === fields.name)
        && (previous.given !== copy.given || previous.family !== copy.family)) {
        profile.given = copy.given || (!copy.family ? fields.name : '');
        profile.family = copy.family;
      }
      if (!pending(personId, 'organizations') && previous.managed?.includes('organizations')
        && (person.profile.organizations === undefined || equal(previous.organizations, person.profile.organizations)) && !equal(previous.organizations, organizations)) {
        profile.organizations = organizations;
      }
      if (Object.keys(profile).length) accepted.profile = profile;
    }
    if (isNew) Object.assign(accepted, fields, { name: fields.name || fields.phones?.[0] || fields.emails?.[0] || 'Без имени' });
    if (!previous || previous.deleted || Object.keys(accepted).length || (previous.given ?? '') !== copy.given || (previous.family ?? '') !== copy.family || !equal(previous.organizations, organizations)) {
      journal.push(journalChange(personId, accepted, account, copy, isNew, now));
    }
    updates.push(copy);
    byPerson.set(personId, [...siblings.filter((item) => item.account !== account || item.identity !== identity), { ...copy, account }]);
    if (person) {
      indexPerson(person, true);
      Object.assign(person, accepted);
      indexPerson(person);
    } else if (isNew) {
      const created: Person = { id: personId, status: 'active', name: accepted.name!, phones: [], emails: [], telegram: [], addresses: [], note: '',
        points: [], roles: [], createdAt: now, ...accepted };
      people.set(personId, created);
      indexPerson(created);
    }
  }
  return { updates, journal };
}
