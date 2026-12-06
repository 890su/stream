// «✨ Разобрать» in the closing report (CONCEPT.md §2.9, owner 2026-12-06): the owner's free text of what was done goes
// to the AI, which lays it out over the report fields of registry/tasks.json — every field a string, "" when the text
// does not say it. Nothing is written to the journal: the owner sees the fields, edits and saves them himself; the
// spend goes to the month's usage and the AI log. Pure input, schema and answer checks; the call is injected.
import { HttpError } from '../server/errors.ts';
import { tasksConfig } from '../config.ts';
import { nameId } from '../ids.ts';
import type { JournalStore } from '../store/store.ts';

export interface ReportField { key: string; title: string; type: string }
export interface ReportInput { now: string; title: string; text: string; fields: ReportField[]; currencies: string[] }
export type ReportReader = (input: ReportInput) => Promise<{ values: Record<string, string>; usage?: { input_tokens: number; output_tokens: number } }>;

// The fields the AI fills: every report field but the text itself, and the currency of money fields.
export function readableFields(keys: string[]): ReportField[] {
  const fields = tasksConfig.report_fields;
  const known = [...new Set(keys)].filter((key) => Object.hasOwn(fields, key) && fields[key]!.type !== 'longtext');
  return known.map((key) => ({ key, title: fields[key]!.title, type: fields[key]!.type }));
}

// The answer's schema: { values: { key: string } } with every asked field required (no unions — "" means unsaid).
export function reportSchema(fields: ReportField[]): Record<string, unknown> {
  const keys = [...fields.map((field) => field.key), ...(fields.some((field) => field.type === 'money') ? ['currency'] : [])];
  return { type: 'object', additionalProperties: false, required: ['values'], properties: {
    values: { type: 'object', additionalProperties: false, required: keys, properties: Object.fromEntries(keys.map((key) => [key, { type: 'string' }])) } } };
}

export const REPORT_INSTRUCTIONS = `Ты раскладываешь отчёт владельца о закрытой задаче по полям. Владелец — мастер сервиса (компьютеры, сети,
видеонаблюдение, умный дом). Даны название задачи (title), его свободный текст (text) и поля (fields: key, title, type).
Верни в values строку для каждого поля; если текст этого не говорит — пустую строку "". Ничего не выдумывай.
- note («Результат») — что сделано, одной короткой фразой.
- left («Что осталось») — что ещё нужно сделать потом, как задачу; "" если всё сделано.
- minutes — длительность: число минут цифрами («1,5 часа» → "90").
- money — сумма числом без валюты («300 злотых» → "300"); currency — код из currencies, если назван.
- datetime — дата и время в ISO 8601, только если они названы явно; now — текущее время для «сегодня», «вчера».
- tags — метки через пробел без «#».`;

// The AI's values, kept only for asked fields (and the currency when known), trimmed and cut to 500 characters.
export function restoreValues(raw: unknown, fields: ReportField[], currencies: string[]): Record<string, string> {
  const values = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { values?: unknown }).values : null;
  const given = values && typeof values === 'object' && !Array.isArray(values) ? values as Record<string, unknown> : {};
  const result: Record<string, string> = {};
  for (const { key } of fields) {
    const value = typeof given[key] === 'string' ? (given[key] as string).trim().slice(0, 500) : '';
    if (value) result[key] = value;
  }
  const currency = typeof given.currency === 'string' ? given.currency.trim().toUpperCase() : '';
  if (currency && currencies.includes(currency) && fields.some((field) => field.type === 'money')) result.currency = currency;
  return result;
}

export async function readReport({ store, reader, title, text, keys }: { store: JournalStore; reader: ReportReader; title: string; text: string; keys: string[] }): Promise<{ values: Record<string, string> }> {
  const typed = text.trim();
  if (!typed) throw new HttpError(400, 'Напишите отчёт — что сделано, что осталось, сколько заняло');
  if (typed.length > tasksConfig.report_ai.max_chars) throw new HttpError(400, `Отчёт длиннее ${tasksConfig.report_ai.max_chars} знаков — сократите его`);
  const fields = readableFields(keys);
  if (!fields.length) throw new HttpError(400, 'Нет полей отчёта для разбора');
  const at = new Date().toISOString();
  const budget = tasksConfig.ai.monthly_budget_usd;
  if (store.triage.spent(at.slice(0, 7)) >= budget) throw new HttpError(409, `Исчерпан лимит трат на ИИ за месяц (${budget} $)`);
  const output = await reader({ now: at, title: title.slice(0, 200), text: typed, fields, currencies: tasksConfig.currencies }).catch((error: unknown) => {
    throw new HttpError(502, `ИИ не ответил: ${error instanceof Error ? error.message : error}`.slice(0, 300));
  });
  const values = restoreValues({ values: output.values }, fields, tasksConfig.currencies);
  const price = tasksConfig.ai.price_per_mtok;
  const cost = output.usage ? (output.usage.input_tokens * price.input + output.usage.output_tokens * price.output) / 1e6 : 0;
  if (output.usage) store.triage.addUsage(at.slice(0, 7), output.usage.input_tokens, output.usage.output_tokens, cost);
  store.ailog.run({ id: nameId(`ai-run|report|${at}`), at, processor: tasksConfig.report_ai.processor, model: tasksConfig.ai.model, stream: 'report', messages: 0,
    input_tokens: output.usage?.input_tokens ?? 0, output_tokens: output.usage?.output_tokens ?? 0, cost_usd: cost, input: { fields: fields.length, text: typed.length }, output: { filled: Object.keys(values).length } });
  return { values };
}
