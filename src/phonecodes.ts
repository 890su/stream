// One-time codes from SMS (owner 2026-12-31: «нужны только коды»; decisions.md). The phone sends an SMS that looks like a code
// (POST /api/phone/code); the server keeps it in memory for TTL_MS and shows it on top of Stream — never in the journal, a
// backup or search: a code is useless minutes later, the amounts and accounts in it are not. A restart forgets them.
// `codeOf` — the code in a text (a word of a code, then 4–8 digits); `CodeBox` — the codes alive now.

export const TTL_MS = 15 * 60_000;
const MAX = 20;
const MAX_TEXT = 1000;

// The words that make a number a code: Polish, English, Russian, Belarusian.
const WORD = /(kod|code|код|hasł|hasl|passw|парол|pin\b|otp|blik|weryfik|verif|autoryz|authori[sz]|jednoraz|подтвер|потвер|одноразов)/iu;
// A code: 4–8 digits or «123-456» / «123 456», not part of a longer number, an amount, a date or a time.
const CODE = /(?<![\d.,:/\-+])(\d{3}[- ]\d{3}|\d{4,8})(?![\d:/]|[.,]\d|-\d|\s?(?:zł|zl|pln|eur|usd|byn|руб|р\.|€|\$))/giu;

// The code of a text, or null when it is no code message.
export function codeOf(text: string): string | null {
  const body = String(text ?? '');
  const word = WORD.exec(body);
  if (!word) return null;
  const found = [...body.matchAll(CODE)];
  if (!found.length) return null;
  // The first code after the word, else the one nearest before it («123456 to Twój kod»).
  const after = found.find((match) => match.index! >= word.index);
  const pick = after ?? found[found.length - 1]!;
  return pick[1]!;
}

export type SmsCode = { id: string; from: string; code: string; text: string; at: string };

// The codes alive now, newest first.
export class CodeBox {
  #items: (SmsCode & { until: number })[] = [];
  #now: () => number;

  constructor(now: () => number = Date.now) { this.#now = now; }

  // A code SMS from the phone; null when the text holds no code or it is too old already. A resend changes nothing.
  add({ from, text, at }: { from: string; text: string; at: number }): SmsCode | null {
    const code = codeOf(text);
    if (!code || !Number.isFinite(at) || this.#now() - at >= TTL_MS) return null;
    const id = `${from}|${at}|${code}`;
    const known = this.#items.find((item) => item.id === id);
    if (known) return strip(known);
    const item = { id, from: String(from).trim().slice(0, 60) || 'SMS', code, text: String(text).slice(0, MAX_TEXT), at: new Date(at).toISOString(), until: at + TTL_MS };
    this.#items = [item, ...this.#items].sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX);
    return strip(item);
  }

  list(): SmsCode[] {
    const now = this.#now();
    this.#items = this.#items.filter((item) => item.until > now);
    return this.#items.map(strip);
  }
}

const strip = ({ until: _until, ...item }: SmsCode & { until: number }): SmsCode => item;
