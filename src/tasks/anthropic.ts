import Anthropic from '@anthropic-ai/sdk';
import { tasksConfig } from '../config.ts';
import { PLAN_INSTRUCTIONS, PLAN_SCHEMA, restoreNulls, type PlanInput, type PlanOutput, type Planner } from './planner.ts';
import { TITLE_RULE, type NameInput, type NameOutput, type Namer } from './namer.ts';
import { RECHECK_INSTRUCTIONS, RECHECK_SCHEMA, restoreRecheck, type RecheckInput, type Rechecker } from './recheckplan.ts';
import type { DraftInput, DraftWriter } from './draft.ts';
import { REPORT_INSTRUCTIONS, reportSchema, type ReportInput, type ReportReader } from './reportread.ts';
import { WORK_INSTRUCTIONS, WORK_SCHEMA, type WorkInput, type WorkReader, type RawLine } from './workread.ts';
import { composerConfig, worksConfig } from '../config.ts';

// The AI planner for the task triage (CONCEPT.md §2.8, §6): one structured-output call per batch.
// Model, effort and limits — registry/tasks.json; the key — ANTHROPIC_API_KEY in /srv/stream/.env.

// baseURL — only for tests against a fake API.
export function anthropicPlanner(apiKey: string, baseURL?: string): Planner {
  const client = new Anthropic({ apiKey, ...(baseURL ? { baseURL } : {}) });
  const { model, effort, max_tokens } = tasksConfig.ai;
  // Stable part first, so it can be cached: instructions and the task templates.
  const messageRules = tasksConfig.ai.message_rules.map((rule) => `- ${rule}`).join('\n');
  const system = `${PLAN_INSTRUCTIONS}\n\nДействие и контекст:\n${messageRules}\n\nШаблоны задач (name, метка, исполнитель, filed, что сделать):\n${tasksConfig.templates
    .filter((template) => !template.legacy)
    .map((template) => `- ${template.name} ${template.tag ?? '(без метки)'} → ${template.assignee}${template.filed ? ', filed: true' : ''}: ${template.title}. ${template.instruction}`).join('\n')}`;

  return async (input: PlanInput): Promise<PlanOutput> => {
    const { templates, ...batch } = input;
    const response = await client.messages.create({
      model,
      max_tokens,
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      output_config: { effort: effort as 'low' | 'medium' | 'high', format: { type: 'json_schema', schema: PLAN_SCHEMA as unknown as Record<string, unknown> } },
      messages: [{ role: 'user', content: `Открытые задачи, предыдущие сообщения беседы (context) и новые сообщения (JSON):\n${JSON.stringify(batch)}` }],
    });
    if (response.stop_reason === 'refusal') throw new Error('модель отказалась разбирать пачку');
    if (response.stop_reason === 'max_tokens') throw new Error('ответ модели не уместился в max_tokens');
    const text = response.content.find((block) => block.type === 'text');
    if (!text || text.type !== 'text') throw new Error('модель не вернула разбор');
    const parsed = JSON.parse(text.text) as Pick<PlanOutput, 'tasks' | 'conversation_only' | 'questions'>;
    if (!Array.isArray(parsed.tasks) || !Array.isArray(parsed.conversation_only)) throw new Error('модель вернула неполный разбор');
    return { ...restoreNulls(parsed), usage: { input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens } };
  };
}

// «✨ Сверить с перепиской» (recheck.ts): one structured-output call per pass; the instruction is cached.
export function anthropicRechecker(apiKey: string, baseURL?: string): Rechecker {
  const client = new Anthropic({ apiKey, ...(baseURL ? { baseURL } : {}) });
  const { model, effort, max_tokens } = tasksConfig.ai;
  return async (input: RecheckInput) => {
    const response = await client.messages.create({
      model, max_tokens,
      system: [{ type: 'text', text: RECHECK_INSTRUCTIONS, cache_control: { type: 'ephemeral' } }],
      output_config: { effort: effort as 'low' | 'medium' | 'high', format: { type: 'json_schema', schema: RECHECK_SCHEMA as unknown as Record<string, unknown> } },
      messages: [{ role: 'user', content: `Запись, другие записи и переписка (JSON):\n${JSON.stringify(input)}` }],
    });
    if (response.stop_reason === 'refusal') throw new Error('модель отказалась сверять запись');
    if (response.stop_reason === 'max_tokens') throw new Error('ответ модели не уместился в max_tokens');
    const text = response.content.find((block) => block.type === 'text');
    if (!text || text.type !== 'text') throw new Error('модель не вернула сверку');
    return { ...restoreRecheck(JSON.parse(text.text) as { proposals?: unknown }), usage: { input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens } };
  };
}

// Titles of tasks the owner made by hand (namer.ts): one small structured-output call per task.
const NAME_SCHEMA = { type: 'object', additionalProperties: false, required: ['title'], properties: { title: { type: 'string' } } };
export function anthropicNamer(apiKey: string, baseURL?: string): Namer {
  const client = new Anthropic({ apiKey, ...(baseURL ? { baseURL } : {}) });
  const system = `Ты называешь задачу владельца по её сообщениям. Верни одно название, по-русски.
${TITLE_RULE}`;
  return async (input: NameInput): Promise<NameOutput> => {
    const response = await client.messages.create({
      model: tasksConfig.ai.model, max_tokens: 300,
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: NAME_SCHEMA } },
      messages: [{ role: 'user', content: `Задача и её сообщения (JSON):
${JSON.stringify(input)}` }],
    });
    const text = response.content.find((block) => block.type === 'text');
    if (response.stop_reason === 'refusal' || !text || text.type !== 'text') throw new Error('модель не дала названия');
    return { title: (JSON.parse(text.text) as { title: string }).title, usage: { input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens } };
  };
}

// ✨ «Подсказать ответ» and «Перевести» (draft.ts): one small structured-output call; the instruction is cached.
const DRAFT_SCHEMA = { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string' } } };
export const DRAFT_INSTRUCTIONS = `Ты помогаешь владельцу (сервис: компьютеры, сети, видеонаблюдение, умный дом) писать собеседнику в мессенджере.
Даны последние сообщения беседы (messages: from — кто, direction — incoming от собеседника, outgoing и note — владелец) и
то, что владелец уже набрал (draft). Верни только готовый текст в поле text — без кавычек, пояснений и подписи.
mode = reply — ответ владельца на последнее, что ждёт ответа. Если draft не пустой — это начало или мысль владельца:
сохрани её смысл и доведи до готового сообщения. Пиши на языке, на котором пишет собеседник (по его последним
сообщениям), в манере владельца по его прошлым сообщениям: коротко, по делу, как в мессенджере. Не выдумывай цены, даты,
сроки, адреса и обещания, которых нет в переписке или в draft, — на их место ставь «…».
mode = translate — переведи draft на язык собеседника (язык его последних сообщений). Если draft уже на этом языке —
исправь только ошибки. Сохрани смысл, тон, имена, числа и ссылки; ничего не добавляй.`;
export function anthropicWriter(apiKey: string, baseURL?: string): DraftWriter {
  const client = new Anthropic({ apiKey, ...(baseURL ? { baseURL } : {}) });
  return async (input: DraftInput) => {
    const response = await client.messages.create({
      model: tasksConfig.ai.model, max_tokens: composerConfig.ai.max_tokens,
      system: [{ type: 'text', text: `${DRAFT_INSTRUCTIONS}\n${composerConfig.ai.instructions}`, cache_control: { type: 'ephemeral' } }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: DRAFT_SCHEMA } },
      messages: [{ role: 'user', content: `Беседа, набранное и режим (JSON):
${JSON.stringify(input)}` }],
    });
    if (response.stop_reason === 'refusal') throw new Error('модель отказалась');
    if (response.stop_reason === 'max_tokens') throw new Error('ответ не уместился');
    const text = response.content.find((block) => block.type === 'text');
    if (!text || text.type !== 'text') throw new Error('модель не вернула текст');
    return { text: (JSON.parse(text.text) as { text: string }).text, usage: { input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens } };
  };
}

// «✨ Разобрать» in the closing report (reportread.ts): one small structured-output call; the schema follows the fields.
export function anthropicReportReader(apiKey: string, baseURL?: string): ReportReader {
  const client = new Anthropic({ apiKey, ...(baseURL ? { baseURL } : {}) });
  return async (input: ReportInput) => {
    const response = await client.messages.create({
      model: tasksConfig.ai.model, max_tokens: tasksConfig.report_ai.max_tokens,
      system: [{ type: 'text', text: REPORT_INSTRUCTIONS, cache_control: { type: 'ephemeral' } }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: reportSchema(input.fields) } },
      messages: [{ role: 'user', content: `Задача, отчёт владельца и поля (JSON):
${JSON.stringify(input)}` }],
    });
    if (response.stop_reason === 'refusal') throw new Error('модель отказалась');
    if (response.stop_reason === 'max_tokens') throw new Error('ответ не уместился');
    const text = response.content.find((block) => block.type === 'text');
    if (!text || text.type !== 'text') throw new Error('модель не вернула поля');
    return { values: (JSON.parse(text.text) as { values: Record<string, string> }).values, usage: { input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens } };
  };
}

// «Разложить» in the work log (workread.ts): one small structured-output call.
export function anthropicWorkReader(apiKey: string, baseURL?: string): WorkReader {
  const client = new Anthropic({ apiKey, ...(baseURL ? { baseURL } : {}) });
  return async (input: WorkInput) => {
    const response = await client.messages.create({
      model: tasksConfig.ai.model, max_tokens: worksConfig.ai.max_tokens,
      system: [{ type: 'text', text: WORK_INSTRUCTIONS, cache_control: { type: 'ephemeral' } }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: WORK_SCHEMA } },
      messages: [{ role: 'user', content: `Задача, запись владельца и виды строк (JSON):\n${JSON.stringify(input)}` }],
    });
    if (response.stop_reason === 'refusal') throw new Error('модель отказалась');
    if (response.stop_reason === 'max_tokens') throw new Error('ответ не уместился');
    const text = response.content.find((block) => block.type === 'text');
    if (!text || text.type !== 'text') throw new Error('модель не вернула строки');
    return { lines: (JSON.parse(text.text) as { lines: RawLine[] }).lines, usage: { input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens } };
  };
}
