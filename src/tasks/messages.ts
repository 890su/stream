// A journal message as the AI reads it (triage, naming): its text after the owner's edits, a call or a file in words,
// and who it is from. Pure over the store — no AI here.
import type { JournalStore } from '../store/store.ts';
import type { JournalEvent } from '../contracts/validate.ts';
import { partyOf, partyOfEvent } from './parties.ts';

export type MessageDirection = 'incoming' | 'outgoing' | 'note' | 'unknown';

export function messageDirection(event: JournalEvent): MessageDirection {
  const data = event.payload.data ?? {};
  const phone = (data.sms ?? data.call) as { direction: string } | undefined;
  if (phone?.direction === 'unknown') return 'unknown';
  if (phone) return phone.direction === 'out' ? 'outgoing' : 'incoming';
  if (event.author !== 'me') return 'incoming';
  return data.telegram || data.viber || data.whatsapp || data.email || data.outbound ? 'outgoing' : 'note';
}

export const hasForwardOrigin = (event: JournalEvent): boolean =>
  Boolean((event.payload.data?.telegram as { forward?: unknown } | undefined)?.forward)
  || Boolean(event.kind === 'text' && event.author === 'me' && event.payload.data?.outbound && event.payload.ref?.type === 'event');

export function describe(event: JournalEvent, store: JournalStore): { text: string; tags: string[]; deleted: boolean } {
  let text = event.payload.text ?? '';
  let tags = event.payload.tags ?? [];
  let deleted = false;
  for (const correction of store.triage.corrections(event.id)) {
    const op = correction.payload.data?.op;
    // An edit carries the whole new tag list; none means all were removed (web/shared.js makeCorrection, projection.js).
    if (op === 'edit') { text = correction.payload.text ?? text; tags = correction.payload.tags ?? []; }
    if (op === 'delete') deleted = true;
    if (op === 'restore') deleted = false;
  }
  const data = event.payload.data ?? {};
  const call = data.call as { direction: string; duration_s?: number; name?: string; number?: string } | undefined;
  if (call) text = `[звонок ${call.direction}${call.duration_s ? `, ${call.duration_s} с` : ''}, ${call.name || call.number || 'скрытый номер'}]`;
  // A letter: its subject first (CONCEPT.md §8.5), the AI sees what it is about.
  const mail = (data.email ?? data.outbound) as { subject?: string } | undefined;
  if (mail?.subject) text = `[письмо «${mail.subject}»] ${text}`.trim();
  const media = event.payload.media ?? [];
  if (event.kind === 'voice') text = `[голосовое без расшифровки]${text ? ` ${text}` : ''}`;
  else if (media.length && !text) text = `[${event.kind === 'photo' ? 'фото' : 'файл'} без подписи]`;
  return { text, tags, deleted };
}

export function from(event: JournalEvent): string {
  // The phone companion stores every call and SMS as mine; an incoming one is from the caller.
  if (partyOfEvent(event) !== partyOf(event.author)) {
    const phone = (event.payload.data?.call ?? event.payload.data?.sms) as { name?: string; number?: string } | undefined;
    return phone?.name?.trim() || phone?.number || 'скрытый номер';
  }
  if (event.author === 'me') return 'владелец';
  const mail = event.payload.data?.email as { from_name?: string; from?: string } | undefined; // a letter (CONCEPT.md §8.5)
  if (mail) return mail.from_name || mail.from || event.author;
  const messenger = (event.payload.data?.viber ?? event.payload.data?.whatsapp) as { chat?: string } | undefined;
  if (messenger?.chat) return messenger.chat;
  const telegram = event.payload.data?.telegram as { from_name?: string; chat_title?: string } | undefined;
  return telegram?.from_name || telegram?.chat_title || event.author;
}
