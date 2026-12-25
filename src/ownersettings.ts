import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';

// The owner's settings made on the System screen and in ⋮ (docs/plans/2026-11-21-workspace-redesign-design.md,
// docs/plans/2026-11-25-read-queue-and-task-talk-design.md): how the AI makes new tasks — `unconfirmed` (it proposes,
// the owner confirms; the default) or `confirmed` (real at once) — and after how many quiet days a read conversation
// goes to the archive (default 3, 0 = never, at most 30). Kept in the data volume (`settings.json`) next to the
// switches; system state, not the journal. Also how channels look in the conversation list (`channel_looks`, 2026-12-02):
// per channel a caption beside the icon (may be empty), a colour and an own icon (a small image as a data URL).

export type TriageNewTasks = 'unconfirmed' | 'confirmed';
// One channel's look: `label` — the caption beside the icon (empty = none), `color` — #rrggbb, `icon` — an own image.
export type ChannelLook = { label?: string; color?: string; icon?: string };
export type ChannelLooks = Record<string, ChannelLook>;
const LOOK_KEY = /^[a-z]{2,12}(_[a-z0-9]{1,8})?$/;
const LOOK_COLOR = /^#[0-9a-fA-F]{6}$/;
const LOOK_ICON = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const LOOK_ICON_MAX = 40_000;
const MODES: readonly TriageNewTasks[] = ['unconfirmed', 'confirmed'];
// Through which of the owner's channels people of the tasks app answer a task's client (design 2026-12-25-tasks-app-manager, stage 2), and
// whether the client sees their name under it. None by default: a reply to a Telegram chat goes by one connector whether the chat is the bot's
// or the owner's own account, and through an own account the client believes the owner writes — the owner switches each on.
export type PeopleReply = Record<string, { reply: boolean; sign: boolean }>;
const REPLY_KEY = /^[a-z][a-z0-9_]{1,40}$/;
const DEFAULT_REPLY: PeopleReply = {};

export class OwnerSettings {
  #file: string;
  #data: { triage_new_tasks?: TriageNewTasks; archive_read_days?: number; channel_looks?: ChannelLooks; people_reply?: PeopleReply };

  constructor(file: string) {
    this.#file = file;
    let saved: { triage_new_tasks?: TriageNewTasks; archive_read_days?: number; channel_looks?: ChannelLooks; people_reply?: PeopleReply } = {};
    try { if (existsSync(file)) saved = JSON.parse(readFileSync(file, 'utf8')); } catch { console.error('Settings: the file is unreadable, defaults'); }
    this.#data = saved;
  }

  static isMode(value: unknown): value is TriageNewTasks { return (MODES as readonly unknown[]).includes(value); }

  static isArchiveDays(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 30;
  }

  triageNewTasks(): TriageNewTasks { return OwnerSettings.isMode(this.#data.triage_new_tasks) ? this.#data.triage_new_tasks : 'unconfirmed'; }

  setTriageNewTasks(value: TriageNewTasks): void {
    if (!OwnerSettings.isMode(value)) throw new Error('Нужно value: unconfirmed или confirmed');
    this.#data = { ...this.#data, triage_new_tasks: value };
    this.#save();
  }

  // Quiet days before a read conversation leaves the queue (CONCEPT.md §2.5). Missing or corrupt → 3.
  archiveReadDays(): number { return OwnerSettings.isArchiveDays(this.#data.archive_read_days) ? this.#data.archive_read_days : 3; }

  setArchiveReadDays(value: number): void {
    if (!OwnerSettings.isArchiveDays(value)) throw new Error('Нужно число дней от 0 до 30');
    this.#data = { ...this.#data, archive_read_days: value };
    this.#save();
  }

  // The looks of channels as the owner set them; a corrupt file gives none.
  channelLooks(): ChannelLooks {
    try { return OwnerSettings.checkLooks(this.#data.channel_looks ?? {}); } catch { return {}; }
  }

  // Validates and cleans a whole set of looks: only known fields, a caption up to 6 characters, a colour #rrggbb, an
  // icon a small PNG / JPEG / WebP data URL. Throws a Russian reason.
  static checkLooks(value: unknown): ChannelLooks {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Нужен объект внешнего вида каналов');
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length > 12) throw new Error('Слишком много каналов');
    const looks: ChannelLooks = {};
    for (const [key, raw] of entries) {
      if (!LOOK_KEY.test(key)) throw new Error(`Неизвестный канал: ${key}`);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`Некорректные настройки канала ${key}`);
      const { label, color, icon } = raw as Record<string, unknown>;
      const look: ChannelLook = {};
      if (label !== undefined) {
        if (typeof label !== 'string' || [...label.trim()].length > 6) throw new Error('Подпись — не больше 6 символов');
        look.label = label.trim();
      }
      if (color !== undefined) {
        if (typeof color !== 'string' || !LOOK_COLOR.test(color)) throw new Error('Цвет — вида #1a2b3c');
        look.color = color.toLowerCase();
      }
      if (icon !== undefined) {
        if (typeof icon !== 'string' || icon.length > LOOK_ICON_MAX || !LOOK_ICON.test(icon)) throw new Error('Значок — небольшая картинка PNG, JPEG или WebP');
        look.icon = icon;
      }
      if (Object.keys(look).length) looks[key] = look;
    }
    return looks;
  }

  setChannelLooks(value: unknown): void {
    this.#data = { ...this.#data, channel_looks: OwnerSettings.checkLooks(value) };
    this.#save();
  }

  peopleReply(): PeopleReply {
    try { return this.#data.people_reply ? OwnerSettings.checkPeopleReply(this.#data.people_reply) : { ...DEFAULT_REPLY }; } catch { return { ...DEFAULT_REPLY }; }
  }
  static checkPeopleReply(value: unknown): PeopleReply {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Нужен объект каналов');
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length > 30) throw new Error('Слишком много каналов');
    const out: PeopleReply = {};
    for (const [key, raw] of entries) {
      if (!REPLY_KEY.test(key)) throw new Error(`Неизвестный канал: ${key}`);
      const { reply, sign } = (raw ?? {}) as Record<string, unknown>;
      if (typeof reply !== 'boolean' || typeof sign !== 'boolean') throw new Error(`У канала ${key} нужны reply и sign — да или нет`);
      out[key] = { reply, sign };
    }
    return out;
  }
  setPeopleReply(value: unknown): void {
    this.#data = { ...this.#data, people_reply: OwnerSettings.checkPeopleReply(value) };
    this.#save();
  }

  #save(): void {
    const temporary = `${this.#file}.tmp`;
    writeFileSync(temporary, JSON.stringify(this.#data));
    renameSync(temporary, this.#file);
  }
}
