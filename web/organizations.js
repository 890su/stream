// Groups contacts by explicit company membership without merging directory records, ordered by latest chat activity.
import { contactList } from './contactspanel.js';

const normal = (text) => String(text ?? '').trim().toLowerCase().replaceAll('ё', 'е').replace(/\s+/g, ' ');
const latest = (a, b) => String(b.last ?? '').localeCompare(String(a.last ?? '')) || a.title.localeCompare(b.title, 'ru') || a.id.localeCompare(b.id);

export function organizationList(people, conversations, counterparties = [], query = '') {
  const contacts = contactList(people, conversations, '', counterparties);
  const rows = new Map(contacts.filter((item) => item.id).map((item) => [item.id, item]));
  const companies = counterparties.filter((item) => item.kind !== 'person' && item.kind !== 'address'
    && !['deleted', 'archived'].includes(item.status) && item.title?.trim());
  const byId = new Map(companies.map((item) => [item.id, item]));
  const byName = new Map();
  for (const item of companies) {
    const name = normal(item.title);
    byName.set(name, [...(byName.get(name) ?? []), item]);
  }
  const groups = new Map(companies.map((item) => [item.id, { id: item.id, title: item.title, contacts: [] }]));
  const assigned = new Set();
  for (const person of people.filter((item) => item.status !== 'deleted')) {
    const row = rows.get(person.id);
    if (!row) continue;
    const memberships = new Map();
    for (const role of person.roles ?? []) {
      const company = byId.get(role.counterparty);
      if (company) memberships.set(company.id, company.title);
    }
    for (const copy of (person.google ?? []).filter((item) => !item.deleted)) {
      for (const org of copy.organizations ?? []) {
        const title = org.name?.trim();
        if (!title) continue;
        const known = byName.get(normal(title));
        const company = known?.length === 1 ? known[0] : null;
        memberships.set(company?.id ?? `google:${normal(title)}`, company?.title ?? title);
      }
    }
    for (const [id, title] of memberships) {
      if (!groups.has(id)) groups.set(id, { id, title, contacts: [] });
      groups.get(id).contacts.push(row);
      assigned.add(person.id);
    }
  }
  const unassigned = contacts.filter((item) => !item.id || !assigned.has(item.id));
  if (unassigned.length) groups.set('unassigned', { id: 'unassigned', title: 'Без организации', contacts: unassigned });
  const words = normal(query).split(' ').filter(Boolean);
  const named = (group) => words.every((word) => normal(group.title).includes(word));
  const companyQuery = words.length && [...groups.values()].some(named);
  const matching = new Set(contactList(people, conversations, query, counterparties).map((item) => item.id ?? item.key));
  const contactOrder = (a, b) => String(b.last ?? '').localeCompare(String(a.last ?? '')) || a.name.localeCompare(b.name, 'ru');
  return [...groups.values()].map((group) => {
    group.contacts.sort(contactOrder);
    return { ...group, last: group.contacts[0]?.last ?? null };
  })
    .filter((group) => !companyQuery || named(group))
    .map((group) => !words.length || named(group) ? group
      : { ...group, contacts: group.contacts.filter((item) => matching.has(item.id ?? item.key)) })
    .filter((group) => !words.length || group.contacts.length || named(group))
    .sort(latest);
}
