// Task triage interface for deciding what work to track and what to keep in the conversation.
import { readFileSync } from 'node:fs';
import { TITLE_RULE } from './namer.ts';
import type { MessageDirection } from './messages.ts';


export interface PlanMessage {
  id: string; time: string; source: string; from: string; party: string; text: string; tags: string[];
  direction: MessageDirection; forwarded?: true;
  reply_to?: string; continues?: string; in_tasks: string[];
  default_project?: string | null; // a hint: the project of this message's source, when the matter fits its scope (CONCEPT.md §2.11)
  person?: string | null; // the directory's name for the author, when known (contacts design §3)
  directive?: string[]; // the owner's tags that order the triage (registry/tags.json "directive": true, triage-ai-v21)
}
// A counterparty the triage may set (contacts design §6): active ones, with their people and job titles.
export interface PlanCounterparty { id: string; kind: string; title: string; address: string; side: string | null; people: string[] }
// A task given as context: its last messages, the conversations (sources) they came from, its last activity.
// items — its checklist; owner_titled — the owner named it, so it is never renamed (CONCEPT.md §2.8).
export interface PlanTask { id: string; title: string; project?: string | null; assignee: string; roles: object; status: string; recent: string[]; chats: string[]; last_at: string; items: { text: string; done: boolean }[]; owner_titled: boolean }
export interface PlanTemplate { name: string; tag: string | null; title: string; assignee: string; filed: boolean; instruction: string }
// context — the last session of the same conversation before the new messages (triage-ai-v19): to understand, not
// to assign; earlier_available — the AI may answer need_earlier and get the session before it.
// An active project: the triage may put tasks in it, in one of its sections.
export interface PlanProject { id: string; title: string; kind: string; scope: string; sections: { id: string; title: string; role?: string }[] }
export interface PlanInput { now: string; job_days: number; projects: PlanProject[]; counterparties: PlanCounterparty[]; templates: PlanTemplate[]; open_tasks: PlanTask[]; closed_tasks: PlanTask[]; context: PlanMessage[]; earlier_available: boolean; messages: PlanMessage[];
  owner_answers?: OwnerAnswer[] }
// The owner answered the AI's question in his own words («Своими словами», web/askline.js): his order for those messages.
export interface OwnerAnswer { message_ids: string[]; text: string }

export interface PlannedTask {
  task_id: string | null; // an open record this continues, or a closed one only as a link (repeats use repeat_of); null for a new one
  title: string;
  responsible: string; // a party: who answers for the result
  executors: string[]; // parties: who does it (may be empty)
  author: string | null; // a party: who asked
  template: string | null;
  due: string | null;
  message_ids: string[];
  confidence: number;
  reason?: string | null; // why these messages go to this task (or a new one), one line — the AI log (triage-ai-v15)
  note: string | null;
  filed: boolean; // nothing to do but file it: the task is created already done
  done: boolean; // the messages say the work is finished: the owner is asked to close it with a report
  alternatives?: string[]; // before v21: other tasks these messages may belong to — since v21 a question instead
  repeat_of?: string | null; // a closed task asked for again: this is a new one with its own report, never a reopen (v21)
  items?: string[]; // checklist items this adds: a step of a job, or the things a list names (CONCEPT.md §2.8)
  rename?: string | null; // a general title for a job that grew past one action
  project?: string | null; // the project of the task (an id from projects), or null when unsure or none
  section?: string | null; // a section of that project
  project_options?: string[]; // when unsure: up to three candidate projects, the owner is asked
  counterparty?: string | null; // an id from counterparties, or null when unsure or none
  counterparty_options?: string[]; // when unsure: up to three candidate counterparties
  counterparty_hint?: string | null; // how to name a new counterparty: a firm or an address
  report?: PlannedReport | null; // with done: what the messages say was done — a draft of the closing report
  draft?: string | null; // #поручить with a named person: the assignment text for them, never sent by the server (v21)
}
// A report draft from the conversation (task manager spec §11): the result in one line and the numbers named.
export interface PlannedReport { note: string | null; duration_min: number | null; cost: number | null; expenses: number | null; currency: string | null }
// The AI is unsure where messages belong (v21): the owner picks — an existing record, a new one or nothing.
export interface PlannedQuestion {
  message_ids: string[]; text: string;
  // executor, draft — only in the questions the rules ask about #поручить (triageapply.ts), never in the AI's answer
  options: { label: string; task_id: string | null; title: string | null; template: string | null; nothing: boolean; executor?: string; draft?: string }[];
}
export interface PlanOutput {
  tasks: PlannedTask[];
  conversation_only: string[]; // messages that need no reply from the owner (optional since v21: no outcome per message)
  questions?: PlannedQuestion[]; // required in the schema; absent in answers before v21 (anthropic.ts defaults to [])
  // Whether the conversation is over after these messages (owner, 2026-11-21, triage-ai-v18): what the other side still
  // waits for from the owner when no task covers it, else null. Keeps the conversation in the queue (web/queue.js).
  unfinished?: string | null;
  // The last session does not say what the new messages are about: ask again with the session before it (v19).
  need_earlier?: boolean;
  usage?: { input_tokens: number; output_tokens: number };
}

export type Planner = (input: PlanInput) => Promise<PlanOutput>;

// The API allows at most 16 union-typed (nullable) parameters in a schema, nested ones counted. These string fields
// are plain strings with '' for none (the instruction says so); `restoreNulls` maps '' back to null.
export const EMPTY_AS_NULL = { task: ['task_id', 'author', 'template', 'due', 'reason', 'note', 'repeat_of', 'rename', 'project', 'section', 'counterparty', 'counterparty_hint', 'draft'], option: ['task_id', 'title', 'template'] } as const;
const orNull = (value: unknown) => (typeof value === 'string' && !value.trim() ? null : value ?? null);
export function restoreNulls<T extends Pick<PlanOutput, 'tasks'> & { questions?: unknown }>(answer: T): T & { questions: PlannedQuestion[] } {
  const tasks = answer.tasks.map((task) => {
    const restored: Record<string, unknown> = { ...task };
    for (const key of EMPTY_AS_NULL.task) if (key in restored) restored[key] = orNull(restored[key]);
    return restored as unknown as PlannedTask;
  });
  const questions = (Array.isArray(answer.questions) ? answer.questions as PlannedQuestion[] : []).map((question) => ({
    ...question,
    options: (question.options ?? []).map((option) => {
      const restored: Record<string, unknown> = { ...option };
      for (const key of EMPTY_AS_NULL.option) restored[key] = orNull(restored[key]);
      return restored as unknown as PlannedQuestion['options'][number];
    }),
  }));
  return { ...answer, tasks, questions };
}

// JSON Schema of the planner's structured output.
export const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['tasks', 'conversation_only', 'questions', 'unfinished', 'need_earlier'],
  properties: {
    conversation_only: { type: 'array', items: { type: 'string' } },
    questions: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['message_ids', 'text', 'options'],
        properties: {
          message_ids: { type: 'array', items: { type: 'string' } },
          text: { type: 'string' },
          options: {
            type: 'array',
            items: {
              type: 'object', additionalProperties: false, required: ['label', 'task_id', 'title', 'template', 'nothing'],
              properties: { label: { type: 'string' }, task_id: { type: 'string' }, title: { type: 'string' }, template: { type: 'string' }, nothing: { type: 'boolean' } },
            },
          },
        },
      },
    },
    unfinished: { type: ['string', 'null'] },
    need_earlier: { type: 'boolean' },
    tasks: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['task_id', 'title', 'responsible', 'executors', 'author', 'template', 'due', 'message_ids', 'confidence', 'reason', 'note', 'filed', 'done', 'repeat_of', 'items', 'rename', 'project', 'section', 'project_options', 'report', 'counterparty', 'counterparty_options', 'counterparty_hint', 'draft'],
        properties: {
          task_id: { type: ['string', 'null'] },
          reason: { type: 'string' },
          draft: { type: 'string' },
          title: { type: 'string' },
          responsible: { type: 'string' },
          executors: { type: 'array', items: { type: 'string' } },
          author: { type: ['string', 'null'] },
          template: { type: ['string', 'null'] },
          due: { type: ['string', 'null'] },
          message_ids: { type: 'array', items: { type: 'string' } },
          confidence: { type: 'number' },
          note: { type: 'string' },
          filed: { type: 'boolean' },
          done: { type: 'boolean' },
          repeat_of: { type: ['string', 'null'] },
          items: { type: 'array', items: { type: 'string' } },
          rename: { type: 'string' },
          project: { type: ['string', 'null'] },
          section: { type: 'string' },
          project_options: { type: 'array', items: { type: 'string' } },
          counterparty: { type: ['string', 'null'] },
          counterparty_options: { type: 'array', items: { type: 'string' } },
          counterparty_hint: { type: 'string' },
          report: {
            type: ['object', 'null'], additionalProperties: false, required: ['note', 'duration_min', 'cost', 'expenses', 'currency'],
            properties: { note: { type: ['string', 'null'] }, duration_min: { type: ['number', 'null'] }, cost: { type: ['number', 'null'] }, expenses: { type: ['number', 'null'] }, currency: { type: ['string', 'null'] } },
          },
        },
      },
    },
  },
} as const;

// The text of the instruction is data: registry/prompts/triage-ai-v21.txt; a new version is a new file.
// triage-ai-v21 (docs/plans/2026-11-23-conversation-records-design.md): the conversation's records first, a task for any
// request, done work as a done task, a repeat of a closed record as a new one, a question when unsure where it belongs.
export const PLAN_INSTRUCTIONS = readFileSync(new URL('../../registry/prompts/triage-ai-v21.txt', import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n').trimEnd().replace('{{TITLE_RULE}}', TITLE_RULE);
