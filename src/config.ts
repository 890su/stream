// Registry files loaded once at start: capture limits, tag dictionary, Telegram and WhatsApp accounts, task triage settings.
import { readFileSync } from 'node:fs';
import type { StateTable } from './exchange/states.ts';

export const readSyncConfig = JSON.parse(readFileSync(new URL('../registry/read-sync.json', import.meta.url), 'utf8')) as {
  poll_s: number; batch_size: number; history_days: number;
};

export const composerConfig = JSON.parse(readFileSync(new URL('../registry/composer.json', import.meta.url), 'utf8')) as {
  ai: { max_chars: number; max_tokens: number; instructions: string; styles: { id: string; title: string; instruction: string }[]; languages: { id: string; title: string }[] };
};

export const captureConfig = JSON.parse(readFileSync(new URL('../registry/capture.json', import.meta.url), 'utf8')) as {
  max_event_bytes: number; max_media_bytes: number; max_share_bytes: number;
  default_page_size: number; max_page_size: number; mime_types: string[];
  contact_sync: Record<string, string>;
  contact_profile: Record<string, string>;
  contact_links: Record<string, string[]>;
  min_owner_token_length: number;
  burst_gap_min: number; collapse_chars: number; collapse_lines: number;
  sms_delay_s: number; // an SMS reply waits this long before the phone may take it — «Отменить» meanwhile
  notes_navigation: { field: string; kind?: string; title: string; icon: string }[];
  notebook: { colors: { id: string; label: string }[] };
};

// Tag dictionary (CONCEPT.md §2.2): suggestion hints, auto-activation threshold, engine version.
export const tagConfig = JSON.parse(readFileSync(new URL('../registry/tags.json', import.meta.url), 'utf8')) as {
  version: number; engine: string; auto_threshold: number; suggest_limit: number;
  input_suggestions: boolean; // false — the panel of tags over the input is put away: none offered or switched on there
  tags: Array<{ tag: string; intent?: string; hints: string[]; directive?: boolean }>; // directive — an order to the triage (v21)
};

// Telegram account bots and the owner's own sessions (CONCEPT.md §8.2, §8.2.1): accounts, file limit, reply window, silence threshold.
// An account's session connector is always `telegram_user_<account>`.
export const telegramConfig = JSON.parse(readFileSync(new URL('../registry/telegram.json', import.meta.url), 'utf8')) as {
  version: number;
  accounts: Record<string, { title: string; connector: string; user_connector: string; sphere: string; timezone: string }>;
  media_max_bytes: number; silent_after_s: number; reply_window_h: number;
  // How long an error or a silence of any connection lasts before the feed gets a note of it (a short drop is no news).
  state_note_after_s: Partial<Record<'ok' | 'silent' | 'login_required' | 'error', number>>;
  // The owner's own session of an account (CONCEPT.md §8.2.1): oldest live message written, QR refresh, pulse, reconnect ceiling, waits;
  // how far back a «read up to N» of a chat marks the owner's messages read (§8.4).
  user: { max_age_h: number; qr_refresh_s: number; pulse_s: number; reconnect_max_s: number; send_wait_s: number; download_wait_s: number; receipt_days: number };
  address_book: { frequent_days: number; row_size: number };
};

// WhatsApp linked devices (docs/plans/2026-11-20-whatsapp-baileys-design.md): accounts, file limit, oldest live
// message written, how far back the history sent at linking is taken, reconnect ceiling, QR refresh, pulse while
// connected (below the System screen's silence threshold).
// An account's connector is always `whatsapp_<account>` (the web client derives it).
export const whatsappConfig = JSON.parse(readFileSync(new URL('../registry/whatsapp.json', import.meta.url), 'utf8')) as {
  version: number;
  accounts: Record<string, { title: string; connector: string; sphere: string; timezone: string }>;
  media_max_bytes: number; max_age_h: number; history_h: number; reconnect_max_s: number; qr_refresh_s: number; pulse_s: number;
};
for (const [key, account] of Object.entries(whatsappConfig.accounts)) {
  if (account.connector !== `whatsapp_${key}`) throw new Error(`registry/whatsapp.json: коннектор аккаунта ${key} должен быть whatsapp_${key}`);
}

// Google Calendar (docs/plans/2026-11-20-google-calendar-design.md): how often calendars are read, how far ahead,
// the backoff ceiling, calendars hidden until the owner shows them (id patterns), the name of the synced calendar.
export const googleConfig = JSON.parse(readFileSync(new URL('../registry/google.json', import.meta.url), 'utf8')) as {
  version: number; poll_s: number; contacts_poll_s: number; contact_flush_ms: number; contact_fields: Record<string, string>; contact_marker: string; window_days: number; past_days?: number; reconnect_max_s: number; hidden_by_default: string[]; stream_calendar: string; time_zone: string;
};

// Task triage (CONCEPT.md §2.8): quiet window, AI model and budget, task templates.
export const tasksConfig = JSON.parse(readFileSync(new URL('../registry/tasks.json', import.meta.url), 'utf8')) as {
  version: number; quiet_s: number; quiet_s_by_stream: Record<string, number>; lookback_h: number; max_batch: number; session_gap_h: number; session_messages: number; earlier_max: number; history_days: number; others_in_context: number; reopen_days: number; job_days: number; low_confidence: number; ai_log: { keep_days: number };
  ai: { provider: string; model: string; effort: string; max_tokens: number; monthly_budget_usd: number; price_per_mtok: { input: number; output: number }; processor: string; recheck_processor: string; message_rules: string[] };
  assignees: string[];
  card: { default_duration_min: number; durations_min: number[]; repeats: { every: 'day' | 'week' | 'month' | 'year' | null; label: string }[]; participant_suggestions: number };
  templates: Array<{ name: string; tag: string | null; title: string; assignee: string; filed: boolean; instruction: string; report?: string[]; legacy?: boolean }>;
  report_default: string[]; report_fields: Record<string, { title: string; type: 'datetime' | 'minutes' | 'money' | 'tags' | 'text' | 'longtext' }>; currencies: string[];
  report_ai: { processor: string; max_tokens: number; max_chars: number }; cancel_reasons: string[];
  // The reviews (CONCEPT.md §2.12): the evening one (2026-12-06), the morning planning and the weekly one (2026-12-07).
  review: { evening_at: string; morning_at: string; week_day: number; week_at: string; work_day: [string, string]; waiting_days: number };
};

// Conversations (CONCEPT.md §2.5): the queue — how old a waiting message may be, the «⏱ Отложить» presets.
type SnoozeAt = { hour: number; until_hour?: number; from_hour?: number };
export const conversationsConfig = JSON.parse(readFileSync(new URL('../registry/conversations.json', import.meta.url), 'utf8')) as {
  version: number;
  queue: { since: string; snooze: { minutes: number[]; noon: SnoozeAt; evening: SnoozeAt; tomorrow_day: SnoozeAt; morning: SnoozeAt };
    swipe?: { minutes: number[]; parts: { key: string; label: string; icon: string; hour: number }[]; days: number; day_hour: number } };
};

// Saved task filters (P14): conditions over folded tasks; the first one is the default (web/filters.js).
type FilterCondition = { field: string; op: string; value?: unknown } | { all: FilterCondition[] } | { any: FilterCondition[] };
export const filtersConfig = JSON.parse(readFileSync(new URL('../registry/filters.json', import.meta.url), 'utf8')) as {
  version: number; filters: Array<{ id: string; title: string; all?: FilterCondition[]; any?: FilterCondition[]; order?: 'updated' | 'due'; view?: 'pulse';
    sections?: Array<{ id: string; title: string; folded?: boolean; all?: FilterCondition[]; any?: FilterCondition[] }> }>;
};

// The pulse — the default of «Задачи» (task manager spec §5): block sizes, thresholds and importance weights.
export const pulseConfig = JSON.parse(readFileSync(new URL('../registry/pulse.json', import.meta.url), 'utf8')) as {
  version: number; rows: number; hot_wait_hours: number; watch_alert_days: number; stale_days: number; paused_remind_hours: number;
  money_templates: string[]; weights: { hot: number; money: number; blocks: number; due_soon: number; stale_per_day: number };
};

// Contexts every owner starts with (CONCEPT.md §2.12): fixed ids, renamed or archived by context_change.
export const contextsConfig = JSON.parse(readFileSync(new URL('../registry/contexts.json', import.meta.url), 'utf8')) as {
  defaults: { id: string; key: string; title: string; pos: number }[];
};

// The work log of a task (CONCEPT.md §2.14): the first types of lines, the units, the step of billable time, the AI's limits.
export type WorkParam = { id: string; title: string; kind: 'text' | 'number' | 'minutes' | 'money' | 'date' | 'bool' };
export type WorkType = { id: string; key?: string; title: string; role: 'line' | 'deal' | 'payment'; unit: string | null; act: boolean; params: WorkParam[]; pos: number };
export const worksConfig = JSON.parse(readFileSync(new URL('../registry/works.json', import.meta.url), 'utf8')) as {
  version: number; billable_step_min: number; measure_hint: string; units: string[]; ai: { processor: string; max_tokens: number; max_chars: number; max_lines: number }; types: WorkType[];
};

// Kinds of tasks and their stages (CONCEPT.md §2.17).
export type KindStage = { id: string; title: string; base: 'todo' | 'doing' | 'waiting' | 'review'; next?: string; need?: 'start' | 'rows'; remind_min?: number; steps?: string[] };
export const kindsConfig = JSON.parse(readFileSync(new URL('../registry/kinds.json', import.meta.url), 'utf8')) as { version: number; kinds: { id: string; key: string; title: string; status: string; pos: number; stages: KindStage[] }[] };

// Order bots a project can be handled by (CONCEPT.md §2.15).
export type OrderConnector = { title: string; url: string; secret: string; executor: string; me_account: string; currency: string; poll_s: number; days: number; timeout_s: number; states: StateTable };
export const ordersConfig = JSON.parse(readFileSync(new URL('../registry/orders.json', import.meta.url), 'utf8')) as { version: number; connectors: Record<string, OrderConnector> };

// E-mail as a channel (CONCEPT.md §8.5): the oldest letter read at the first connection, how often «Отправленные» are
// read, the pulse, the reconnect ceiling, the file limit, how many unknown senders the System screen keeps.
export const emailConfig = JSON.parse(readFileSync(new URL('../registry/email.json', import.meta.url), 'utf8')) as {
  version: number; max_age_h: number; sent_poll_s: number; pulse_s: number; reconnect_max_s: number; media_max_bytes: number; unknown_kept: number;
};

// The tasks app for invited people (CONCEPT.md §2.16): its name and the features that are on, how long links and codes live, limits.
export const peopleConfig = JSON.parse(readFileSync(new URL('../registry/people.json', import.meta.url), 'utf8')) as {
  app: { title: string; features: string[] };
  person_features: string[];
  invite_days: number; device_code_minutes: number;
  wrong_codes: { max: number; minutes: number; max_everywhere: number };
  max_bytes_per_person: number; max_people: number; max_devices: number;
};
