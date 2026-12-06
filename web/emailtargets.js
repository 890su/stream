// Where a letter to a person can go (owner, 2026-12-06: «можно было выбрать в том числе email привязанный к компании
// связанной с собеседником»): the person's own addresses with their marks, then the addresses of the companies they
// have a role at («ООО Ромашка · бухгалтерия»). And from which mailbox: the one the latest letter with that address
// went through, else the first box. Pure (tested in node).
import { emailEntries } from './emaillist.js';

// [{ address, label, company — the company's title or null }], the person's first; an address once.
export function emailTargets(person, counterparties = []) {
  const own = emailEntries(person?.emails ?? [], person?.emailLabels ?? {}).map((entry) => ({ ...entry, company: null }));
  const byId = new Map(counterparties.map((item) => [item.id, item]));
  const companies = (person?.roles ?? []).map((role) => byId.get(role.counterparty)).filter((item) => item && item.status !== 'archived')
    .flatMap((company) => emailEntries(company.emails ?? [], company.emailLabels ?? {}).map((entry) => ({ ...entry, company: company.title })));
  const seen = new Set();
  return [...own, ...companies].filter((item) => !seen.has(item.address) && seen.add(item.address));
}

// The words on the chip: «адрес · пометка» or «Компания · пометка».
export const targetText = (target) => (target.company ? `${target.company}${target.label ? ` · ${target.label}` : ''}` : `${target.address}${target.label ? ` · ${target.label}` : ''}`);

// The mailbox for an address: the one its newest letter went through (`conversations` — with views), else the first box.
export function boxFor(address, conversations = [], boxes = []) {
  const views = conversations.find((item) => item.key === `mail:${address}`)?.views ?? [];
  for (const view of [...views].reverse()) {
    const data = view.event?.payload?.data ?? {};
    const account = data.email?.account ?? (data.outbound?.connector?.startsWith('email_') ? data.outbound.connector : null);
    if (account && boxes.some((box) => box.key === account)) return account;
  }
  return boxes[0]?.key ?? null;
}

// The chat a new letter goes to.
export const mailChat = (target, account, title) => ({ key: `${account}|${target.address}`, account, chat_id: target.address, title: title || target.address, group: false });
