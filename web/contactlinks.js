// Fold reversible owner decisions over source contacts, shared by the server and the PWA.
import { conversationOf } from './conversationkey.js';

const active = (p) => p && p.status !== 'deleted';
const unique = (values) => [...new Set(values)];
const pair = (a, b) => [a, b].sort().join('|');
export const sourceCards = (person) => person.sources ?? [person];
export const personById = (people, id) => people.find((p) => p.id === id || p.sources?.some((part) => part.id === id));

// Only an actual, individual message can anchor a binding. Never bind a split, task, group or note.
export function privateKey(event) {
  const data = event?.payload?.data ?? {};
  if (data.telegram && data.telegram.chat_type !== 'private' || data.viber?.group || data.whatsapp?.group) return null;
  const key = conversationOf(event);
  return /^(?:tg:\d+|tel:\+?\d{5,}|mail:[^\s@]+@[^\s@]+|wa:\S+|viber:\S.*)$/u.test(key) ? key : null;
}

export function chatProof(chat) {
  if (!chat || chat.group) return null;
  const view = chat.views?.findLast((v) => !v.deleted && privateKey(v.event) === chat.key);
  return view ? { action: 'bind', chat: chat.key, message: view.id } : null;
}

function combine(parts) {
  if (parts.length === 1) return { ...parts[0] };
  const result = { ...parts[0], sources: parts };
  for (const field of ['phones', 'emails', 'telegram', 'addresses', 'points']) {
    result[field] = unique(parts.flatMap((p) => p[field] ?? []));
  }
  result.note = unique(parts.map((p) => p.note).filter(Boolean)).join('\n');
  result.emailLabels = Object.assign({}, ...parts.map((p) => p.emailLabels).reverse());
  result.google = parts.flatMap((p) => p.google ?? []);
  result.roles = [...new Map(parts.flatMap((p) => p.roles ?? []).map((r) => [JSON.stringify([r.counterparty, r.title]), r])).values()];
  return result;
}

// Server acceptance order wins over device clocks. Pending decisions follow persisted ones.
export function decisions(events) {
  const entries = events.filter((e) => e.kind === 'contact_change' && e.payload.data.contact?.link && e.author === 'me' && e.source === 'app')
    .sort((a, b) => a.received_at && b.received_at ? a.received_at.localeCompare(b.received_at)
      : Number(!a.received_at) - Number(!b.received_at));
  const kept = new Map();
  for (const event of entries) {
    const owner = event.payload.ref.id;
    const link = event.payload.data.contact.link;
    if (link.action === 'undo') {
      if (kept.get(link.target)?.owner === owner) kept.delete(link.target);
    } else kept.set(event.id, { id: event.id, owner, ...link });
  }
  return [...kept.values()];
}

export function linkedPeople(raw, events) {
  const links = decisions(events);
  if (!links.length) return raw;
  const index = new Map(raw.map((p) => [p.id, p]));
  const parents = new Map();
  const root = (id) => { while (parents.has(id)) id = parents.get(id); return id; };
  for (const link of links) {
    if (link.action !== 'merge' || !active(index.get(link.owner)) || !active(index.get(link.other))) continue;
    const main = root(link.owner);
    const other = root(link.other);
    if (main !== other) parents.set(other, main);
  }
  const groups = new Map();
  for (const person of raw) {
    const main = root(person.id);
    if (!groups.has(main)) groups.set(main, [index.get(main)]);
    if (main !== person.id) groups.get(main).push(person);
  }
  const people = new Map([...groups].map(([id, parts]) => [id, combine(parts)]));
  for (const link of links) {
    const owner = root(link.owner);
    const other = root(link.other);
    const p = people.get(owner);
    if (!active(p)) continue;
    const change = { ...link, name: index.get(link.other)?.name };
    (p.decisions ??= []).push(change);
    if (link.action === 'distinct' && other !== owner && active(people.get(other))) {
      (people.get(other).decisions ??= []).push({ ...link, name: p.name });
    }
    if (link.action === 'bind') {
      (p.bound ??= []).push(link.chat);
      if (!p.points.includes(link.chat) && /^(tg:|mail:|tel:\+)/.test(link.chat)) p.points = [...p.points, link.chat];
    }
  }
  return [...people.values()];
}

// A shared address is ambiguous until explicitly assigned. Distinct from legacy first-match task lookups.
const ownersByDirectory = new WeakMap();
export function chatOwners(people) {
  if (ownersByDirectory.has(people)) return ownersByDirectory.get(people);
  const map = new Map();
  for (const p of people) if (active(p)) {
    for (const key of p.points ?? []) map.set(key, map.has(key) ? null : p);
  }
  for (const p of people) if (active(p)) for (const key of p.bound ?? []) map.set(key, p);
  ownersByDirectory.set(people, map);
  return map;
}

// Profile numbers are evidence, not saved bindings. Do not infer identity through a shared or overridden number.
export function telegramPeople(people, recipients) {
  const phones = new Map();
  const names = new Map(); // the name the person set in Telegram (owner, 2026-12-15)
  for (const chat of recipients) {
    if (chat.group || !/^\d+$/.test(chat.chat_id) || !/^\+[1-9]\d{5,14}$/.test(chat.phone)) continue;
    const key = 'tg:' + chat.chat_id;
    if (chat.title && chat.title !== chat.phone && !names.has(key)) names.set(key, chat.title);
    if (!phones.has(key)) phones.set(key, new Set());
    phones.get(key).add('tel:' + chat.phone);
  }
  if (!phones.size) return people;
  const owners = chatOwners(people);
  const links = new Map();
  for (const [key, numbers] of phones) {
    if (owners.has(key) || numbers.size !== 1) continue;
    const [point] = numbers;
    const person = owners.get(point);
    if (!person || person.bound?.includes(point)) continue;
    if (!links.has(person)) links.set(person, []);
    links.get(person).push({ key, phone: point.slice(4), name: names.get(key) ?? '' });
  }
  return people.map((p) => links.has(p) ? { ...p, telegramMatches: links.get(p),
    points: [...p.points, ...links.get(p).map((link) => link.key)] } : p);
}

export function chatPerson(people, chat) {
  if (!chat || chat.group) return null;
  return chatOwners(people).get(chat.key) ?? null;
}

export function jobsOf(person) {
  return sourceCards(person).flatMap((source) => source.profile?.organizations ??
    (source.google ?? []).filter((copy) => !copy.deleted).flatMap((copy) => copy.organizations ?? []));
}

export function nameParts(person) {
  const name = person.profile?.given !== undefined || person.profile?.family !== undefined ? person.profile
    : person.google?.find((copy) => !copy.deleted && (copy.given || copy.family));
  return name ? { given: name.given ?? '', family: name.family ?? '' } : { given: person.name, family: '' };
}

export function personForPoint(party, people) {
  const found = people.filter((p) => active(p) && p.points.includes(party));
  return found.find((p) => p.bound?.includes(party)) ?? found.sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0] ?? null;
}

export function duplicatePairs(people, focus = null) {
  const found = new Map();
  const byId = new Map();
  const ignored = new Set();
  const byPoint = new Map();
  const list = people.filter(active);
  const chosen = focus && list.find((p) => p.id === focus);
  const wanted = new Set(chosen?.points);
  for (const p of list) for (const part of sourceCards(p)) byId.set(part.id, p);
  for (const p of list) for (const d of p.decisions ?? []) {
    if (d.action === 'distinct') ignored.add(pair(byId.get(d.owner)?.id, byId.get(d.other)?.id));
  }
  function suggest(a, b, reason) {
    if (!b || a.id === b.id || (focus && a.id !== focus && b.id !== focus)) return;
    const id = pair(a.id, b.id);
    if (ignored.has(id)) return;
    if (!found.has(id)) found.set(id, { a, b, reasons: [] });
    const reasons = found.get(id).reasons;
    if (!reasons.includes(reason)) reasons.push(reason);
  }
  for (const p of list) {
    for (const point of p.points) {
      if (chosen) {
        if (wanted.has(point)) suggest(chosen, p, point);
        continue;
      }
      if (!byPoint.has(point)) byPoint.set(point, []);
      const others = byPoint.get(point);
      for (const other of others) suggest(other, p, point);
      others.push(p);
    }
    for (const copy of p.google ?? []) if (!copy.deleted) {
      for (const candidate of copy.duplicates ?? []) suggest(p, byId.get(candidate), 'Google Контакты');
    }
  }
  return [...found.values()];
}
