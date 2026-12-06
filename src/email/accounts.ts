import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { MailAccount, MailAccountInput } from './types.ts';

// The mailboxes the owner added on the System screen (CONCEPT.md §8.5): `email-accounts.json` in the data volume, mode
// 600, never in git or the journal; the password never leaves the server. A box is told apart by its address; its
// connector is `email_<8 hex of the address>`, the same after a restart.

export const keyOf = (address: string) => `email_${createHash('sha256').update(address.trim().toLowerCase()).digest('hex').slice(0, 8)}`;
const HOST = /^[a-z0-9.-]{3,253}$/i;
const ADDRESS = /^[^\s@]{1,64}@[^\s@]{1,190}$/;

// What is wrong with a box as entered, in Russian, or null.
export function accountProblem(input: Partial<MailAccountInput>): string | null {
  if (!ADDRESS.test(String(input.address ?? '').trim())) return 'Адрес ящика — вида имя@почта';
  if (!HOST.test(String(input.imap_host ?? '')) || !HOST.test(String(input.smtp_host ?? ''))) return 'Нужны серверы IMAP и SMTP, например imap.example.com';
  for (const port of [input.imap_port, input.smtp_port]) if (!Number.isInteger(port) || port! < 1 || port! > 65535) return 'Порт — число от 1 до 65535';
  if (!String(input.user ?? '').trim()) return 'Нужен логин (обычно сам адрес)';
  if (!String(input.password ?? '')) return 'Нужен пароль приложения';
  return null;
}

export type PublicAccount = Omit<MailAccount, 'password'>;

export class EmailAccounts {
  #file: string;
  #accounts: MailAccount[];

  constructor(file: string) {
    this.#file = file;
    let saved: MailAccount[] = [];
    try { if (existsSync(file)) saved = JSON.parse(readFileSync(file, 'utf8')); } catch { console.error('E-mail: the accounts file is unreadable'); }
    this.#accounts = Array.isArray(saved) ? saved : [];
  }

  list(): PublicAccount[] { return this.#accounts.map(({ password, ...rest }) => rest); }
  all(): MailAccount[] { return [...this.#accounts]; }
  get(key: string): MailAccount | undefined { return this.#accounts.find((item) => item.key === key); }

  // Adds a box, or replaces the one with the same address (a new password). Returns it.
  add(input: MailAccountInput): MailAccount {
    const address = input.address.trim().toLowerCase();
    const account: MailAccount = { key: keyOf(address), address, imap_host: input.imap_host.trim(), imap_port: input.imap_port,
      smtp_host: input.smtp_host.trim(), smtp_port: input.smtp_port, user: input.user.trim(), password: input.password };
    this.#accounts = [...this.#accounts.filter((item) => item.key !== account.key), account];
    this.#save();
    return account;
  }

  remove(key: string): boolean {
    const before = this.#accounts.length;
    this.#accounts = this.#accounts.filter((item) => item.key !== key);
    this.#save();
    return this.#accounts.length < before;
  }

  #save(): void {
    mkdirSync(dirname(this.#file), { recursive: true });
    writeFileSync(this.#file, JSON.stringify(this.#accounts), { mode: 0o600 });
  }
}
