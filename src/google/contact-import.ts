// Matches Google contact copies to people and prepares append-only directory updates.
import { randomUUID } from 'node:crypto';
import type { JournalEvent } from '../contracts/validate.ts';
import type { Person } from '../contacts/fold.ts';
import { phoneNumber } from '../tasks/parties.ts';
import type { ContactFields, GoogleCopy } from '../store/google-contacts.ts';
import type { ContactChanges, GoogleContact } from './people.ts';

const FIELDS = ['name', 'phones', 'emails', 'addresses', 'telegram', 'note'] as const;
type Field = typeof FIELDS[number];
type SavedCopy = GoogleCopy & { account: string };
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const clean = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const unique = (values: string[]) => [...new Set(values.filter(Boolean))].sort();
const phonePoint = (raw: string) => {
  const number = phoneNumber(raw);
  return number.replace('+', '').length >= 5 ? number : '';
};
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

function journalChange(id: string, data: ContactFields, account: string, copy: GoogleCopy, create: boolean, now: string): JournalEvent {
  return {
    id: randomUUID(), schema_version: 1, source: 'google_contacts', author: 'system', ts: now, kind: 'contact_change',
    payload: { ref: { type: 'person', id }, data: { contact: {
      op: create ? 'create' : 'update', ...data,
      google: { account, identity: copy.identity, ...(copy.given || copy.family ? { given: copy.given, family: copy.family } : {}), deleted: copy.deleted, duplicates: copy.duplicates ?? [], organizations: copy.organizations ?? [] },
    } } },
  };
}

export function planGoogleImport(account: string, changes: ContactChanges, existing: Person[], copies: SavedCopy[], events: JournalEvent[], now: string) {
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
    const organizations = (contact.organizations ?? []).map(({ name, title }) => ({ name: clean(name, 200), title: clean(title, 200) }))
      .filter(({ name, title }) => name || title);
    const copy: GoogleCopy = { identity, resourceName: contact.resourceName, personId, fields, deleted: false, duplicates,
      etag: contact.metadata?.sources?.find(({ type }) => type === 'CONTACT')?.etag ?? contact.etag,
      given: clean(contact.names?.[0]?.givenName, 120), family: clean(contact.names?.[0]?.familyName, 120), organizations };
    const siblings = byPerson.get(personId) ?? [];
    const accepted: ContactFields = {};
    if (person) {
      for (const key of FIELDS) {
        const next = fields[key];
        if (next === undefined || equal(next, person[key]) || manual.get(personId)?.has(key)) continue;
        const otherValue = siblings.some((item) => item.account !== account && !item.deleted && item.fields[key]?.length
          && !equal(item.fields[key], next));
        if ((!person[key].length || equal(person[key], previous?.fields[key])) && !otherValue) Object.assign(accepted, { [key]: next });
      }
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
