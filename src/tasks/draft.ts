// ✨ «Подсказать ответ» and «Перевести» over the input (CONCEPT.md §6, owner 2026-11-30): the open conversation's
// latest messages and what the owner has typed go to the AI; the text that comes back replaces the input. Nothing is
// written to the journal: the spend goes to the month's usage and the AI log. Pure input building, the call injected.
import { HttpError } from '../server/errors.ts';
import { tasksConfig, composerConfig } from '../config.ts';
import { nameId } from '../ids.ts';
import type { JournalEvent } from '../contracts/validate.ts';
import type { JournalStore } from '../store/store.ts';
import { describe, from, messageDirection } from './messages.ts';

export type DraftMode = 'reply' | 'translate' | 'transform';
export interface DraftMessage { time: string; from: string; direction: string; text: string }
export interface DraftInput { mode: DraftMode; now: string; messages: DraftMessage[]; draft: string; options?: Record<string, unknown> }
export type DraftWriter = (input: DraftInput) => Promise<{ text: string; usage?: { input_tokens: number; output_tokens: number } }>;

export const DRAFT_PROCESSOR = 'draft-ai-v1';
const MESSAGE_KINDS = new Set(['text', 'voice', 'photo', 'file', 'link', 'call', 'sms']);
const CONTEXT = 30; // the latest messages of the conversation that go along


// The conversation as the AI sees it: the given messages that exist and say something, oldest first, the latest CONTEXT.
export function draftMessages(store: JournalStore, ids: string[]): DraftMessage[] {
  const events = ids.map((id) => store.getEvent(id)).filter((event): event is JournalEvent => Boolean(event) && MESSAGE_KINDS.has(event!.kind))
    .sort((a, b) => a.ts.localeCompare(b.ts));
  const messages: DraftMessage[] = [];
  for (const event of events) {
    const view = describe(event, store);
    if (view.deleted || !view.text.trim()) continue;
    messages.push({ time: event.ts, from: from(event), direction: messageDirection(event), text: view.text.slice(0, 1000) });
  }
  return messages.slice(-CONTEXT);
}

export async function draftAssist({ store, writer, mode, ids, draft, options }: { store: JournalStore; writer: DraftWriter; mode: DraftMode; ids: string[]; draft: string; options?: unknown }): Promise<{ text: string }> {
  if (draft.length > composerConfig.ai.max_chars) throw new HttpError(400, `Текст длиннее ${composerConfig.ai.max_chars} знаков — сократите его`);
  const typed = draft.trim();
  const inputOptions: Record<string, unknown> = {};
  if (mode === 'transform') {
    if (!typed) throw new HttpError(400, 'Напишите текст для обработки');
    const raw = options && typeof options === 'object' && !Array.isArray(options) ? options as Record<string, unknown> : {};
    if (raw.style) {
      const style = composerConfig.ai.styles.find((item) => item.id === raw.style);
      if (!style) throw new HttpError(400, 'Неизвестный стиль');
      inputOptions.style_instruction = style.instruction;
    }
    if (raw.language) {
      if (!composerConfig.ai.languages.some((item) => item.id === raw.language)) throw new HttpError(400, 'Неизвестный язык');
      inputOptions.language = raw.language;
    }
    inputOptions.proofread = raw.proofread === true;
    inputOptions.emojify = raw.emojify === true;
  }
  if (mode === 'translate' && !typed) throw new HttpError(400, 'Нечего переводить — напишите текст во вводе');
  const messages = draftMessages(store, ids);
  if (mode === 'reply' && !messages.length && !typed) throw new HttpError(400, 'Нет переписки для ответа');
  const at = new Date().toISOString();
  const budget = tasksConfig.ai.monthly_budget_usd;
  if (store.triage.spent(at.slice(0, 7)) >= budget) throw new HttpError(409, `Исчерпан лимит трат на ИИ за месяц (${budget} $)`);
  const output = await writer({ mode, now: at, messages, draft: typed, ...(mode === 'transform' ? { options: inputOptions } : {}) }).catch((error: unknown) => {
    throw new HttpError(502, `ИИ не ответил: ${error instanceof Error ? error.message : error}`.slice(0, 300));
  });
  const text = String(output.text ?? '').trim();
  const price = tasksConfig.ai.price_per_mtok;
  const cost = output.usage ? (output.usage.input_tokens * price.input + output.usage.output_tokens * price.output) / 1e6 : 0;
  if (output.usage) store.triage.addUsage(at.slice(0, 7), output.usage.input_tokens, output.usage.output_tokens, cost);
  store.ailog.run({ id: nameId(`ai-run|draft|${mode}|${at}`), at, processor: DRAFT_PROCESSOR, model: tasksConfig.ai.model, stream: `draft:${mode}`, messages: messages.length,
    input_tokens: output.usage?.input_tokens ?? 0, output_tokens: output.usage?.output_tokens ?? 0, cost_usd: cost, input: { mode, messages: messages.length, draft: typed.length }, output: { length: text.length } });
  if (!text) throw new HttpError(502, 'ИИ вернул пустой текст');
  return { text };
}
