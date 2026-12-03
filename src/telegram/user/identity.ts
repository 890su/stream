import type { JournalStore } from '../../store/store.ts';
import type { LiveFeed } from '../../server/live.ts';
import type { Connection } from '../../store/connections.ts';
import { telegramConfig } from '../../config.ts';
import { nameId } from '../../ids.ts';

// Whose Telegram user a personal session signed in as (CONCEPT.md §8.2.1). 2026-12-03: the QR of one account was
// scanned in the app of the other — every message of it was written twice and the replies addressed to the first left
// from the second. So a session must be its account's user: a wrong one reads and sends nothing and is signed out, and
// what it wrote is retracted from the feed by new events — the journal keeps it.

export interface Peer { account: string; me: string }      // a session already signed in
export interface WrongUser { real: string | null; expected: string | null }   // whose user it is; who was expected

type Owner = Pick<Connection, 'account' | 'user_id' | 'user_name' | 'trusted'>;

// null — the user may be this account's. The confirmed bot connection of the account says who its owner is; without
// one, no two accounts may be the same user.
export function wrongUser(account: string, me: string, connections: Owner[], peers: Peer[]): WrongUser | null {
  const owners = connections.filter((item) => item.trusted === true);
  const mine = owners.filter((item) => item.account === account);
  if (mine.some((item) => item.user_id === me)) return null;
  const real = owners.find((item) => item.account !== account && item.user_id === me)?.account
    ?? peers.find((item) => item.account !== account && item.me === me)?.account ?? null;
  if (!real && !mine.length) return null;
  return { real, expected: mine[0]?.user_name ?? null };
}

const title = (account: string) => telegramConfig.accounts[account]?.title ?? account;

// The reason on the System screen, with what to do.
export const rejection = (user: string, account: string, { real, expected }: WrongUser) =>
  `вошли не в тот аккаунт: «${user}»${real ? ` — это ${title(real)}` : ''}. Нужен аккаунт ${title(account)}${expected ? ` («${expected}»)` : ''}: переключитесь на него в Telegram и отсканируйте новый QR (Настройки → Устройства → Подключить устройство)`;

// Takes out of the feed what was written under `wrong` but belongs to `real`: a correction per copy (idempotent).
export function retractCopies(store: JournalStore, live: LiveFeed, wrong: string, real: string): number {
  let count = 0;
  for (const copy of store.telegram.copies(wrong, real, telegramConfig.accounts[wrong]!.connector)) {
    const id = nameId(`tg-wrong-account|${copy.id}`);
    if (store.getEvent(id)) continue;
    // The correction carries the message's own time, so a later «Восстановить» of the owner wins over it.
    const result = store.appendEvent({ id, schema_version: 1, source: 'telegram', author: copy.author, ts: copy.ts,
      kind: 'correction', payload: { ref: { type: 'event', id: copy.id }, data: { op: 'delete', origin: 'telegram', reason: 'wrong_account' } } });
    if (result.created) { live.publish(result.event); count += 1; }
  }
  return count;
}
