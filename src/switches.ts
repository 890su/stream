import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';

// Connections switched off and on from the System screen (owner, 2026-11-21). Off keeps every setting — keys, tokens,
// linked devices: a bot or a client stops, Google stops reading, the triage pauses; a channel that sends from a device
// (Viber bridge, the phone) is answered 503 so the device keeps its queue until it is on again. Kept in the data volume
// (`switches.json`); everything is on until switched off — but the AI triage, which is off until switched on (owner,
// 2026-12-01: «отключить обработку чатов ИИ»), kept as `on` in the same file.

export const CONNECTORS = ['telegram_by', 'telegram_pl', 'telegram_user_by', 'telegram_user_pl', 'whatsapp_pl', 'viber', 'android_phone', 'google_calendar', 'ai_triage', 'orders_by', 'phone_lookup'] as const;
// Off until the owner switches them on.
export const OFF_BY_DEFAULT: readonly string[] = ['ai_triage', 'phone_lookup'];

export class ConnectorSwitches {
  #file: string;
  #off: Record<string, boolean>;
  #on: Record<string, boolean>;
  #listeners = new Set<(id: string, on: boolean) => void>();

  constructor(file: string) {
    this.#file = file;
    let saved: { off?: Record<string, boolean>; on?: Record<string, boolean> } = {};
    try { if (existsSync(file)) saved = JSON.parse(readFileSync(file, 'utf8')); } catch { console.error('Switches: the file is unreadable, all on'); }
    this.#off = saved.off ?? {};
    this.#on = saved.on ?? {};
  }

  static known(id: string): boolean { return (CONNECTORS as readonly string[]).includes(id); }

  isOn(id: string): boolean { return OFF_BY_DEFAULT.includes(id) ? Boolean(this.#on[id]) : !this.#off[id]; }

  off(): string[] { return (CONNECTORS as readonly string[]).filter((id) => !this.isOn(id)); }

  set(id: string, on: boolean): void {
    if (!ConnectorSwitches.known(id)) throw new Error('Неизвестное подключение');
    if (this.isOn(id) === on) return;
    if (OFF_BY_DEFAULT.includes(id)) { if (on) this.#on[id] = true; else delete this.#on[id]; }
    else if (on) delete this.#off[id]; else this.#off[id] = true;
    const temporary = `${this.#file}.tmp`;
    writeFileSync(temporary, JSON.stringify({ off: this.#off, on: this.#on }));
    renameSync(temporary, this.#file);
    for (const listener of this.#listeners) listener(id, on);
  }

  onChange(listener: (id: string, on: boolean) => void): void { this.#listeners.add(listener); }
}
