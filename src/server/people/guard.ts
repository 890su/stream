// What a person of the tasks app may write into their own journal (CONCEPT.md §2.16): tasks, notes and their dictionaries in their own
// name. Anything that belongs to a channel, the system or another service is refused — by a list of what is allowed.
import { HttpError } from '../errors.ts';
import type { JournalEvent } from '../../contracts/validate.ts';

const KINDS = new Set(['text', 'voice', 'photo', 'file', 'link', 'correction', 'task_change', 'project_change', 'goal_change', 'context_change', 'filter_change', 'view_change', 'work_type_change', 'task_kind_change', 'contact_change', 'counterparty_change', 'day_review']);
const SOURCES = new Set(['app', 'share']);
const CHANNEL_DATA = ['outbound', 'telegram', 'viber', 'whatsapp', 'email', 'call', 'sms', 'triage', 'action', 'receipt', 'system', 'question', 'option'];
const CHANNEL_CORRECTIONS = new Set(['remote_delete', 'untrack', 'track', 'answer_question', 'reject_proposal']);

export function guardEvent(event: JournalEvent): void {
  const refuse = (what: string): never => { throw new HttpError(403, `Приложение не записывает ${what}`); };
  if (!KINDS.has(event.kind)) refuse('такие события');
  if (event.author !== 'me' || !SOURCES.has(event.source)) refuse('чужие события');
  const data = event.payload.data ?? {};
  if (event.kind !== 'correction') for (const key of CHANNEL_DATA) if (data[key] !== undefined) refuse('события каналов');
  if (event.kind === 'correction' && (CHANNEL_CORRECTIONS.has(String(data.op)) || data.outbound !== undefined)) refuse('действия в каналах');
  const comment = data.comment as { name?: string } | undefined;
  if (comment?.name !== undefined) refuse('чужие подписи');
  if ((data.task as { remote?: unknown } | undefined)?.remote !== undefined || (data.project as { handler?: unknown } | undefined)?.handler !== undefined) refuse('связи с другими сервисами');
}
