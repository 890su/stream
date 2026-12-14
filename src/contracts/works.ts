// Work lines of a task and their types (CONCEPT.md §2.14): what the JSON Schema cannot say — the parameters of a line are
// flat values under short keys, a currency is a known one, the ids and the parameters of a change are not repeated.
import { HttpError } from '../server/errors.ts';
import { tasksConfig } from '../config.ts';
import type { JournalEvent } from './validate.ts';

const FIELD = /^[a-z][a-z0-9_]{0,39}$/;
const FIELDS_MAX = 20;
const fail = (reason: string): never => { throw new HttpError(400, `Журнал работ: ${reason}`); };
const unique = (ids: string[]) => new Set(ids).size === ids.length;

export function checkWorks(event: JournalEvent): void {
  const type = event.payload.data?.work_type as { params?: { id: string }[] } | undefined;
  if (type?.params && !unique(type.params.map((param) => param.id))) fail('параметры вида повторяются');
  const task = event.payload.data?.task as { works_set?: Record<string, unknown>[]; works_remove?: string[] } | undefined;
  const lines = task?.works_set;
  if (!lines) return;
  if (!unique(lines.map((line) => line.id as string))) fail('строка указана дважды');
  if (task.works_remove?.some((id) => lines.some((line) => line.id === id))) fail('строка и записана, и убрана');
  for (const line of lines) {
    if (typeof line.currency === 'string' && !tasksConfig.currencies.includes(line.currency)) fail('неизвестная валюта');
    const fields = Object.entries((line.fields ?? {}) as Record<string, unknown>);
    if (fields.length > FIELDS_MAX) fail('слишком много параметров');
    for (const [key, value] of fields) {
      const ok = typeof value === 'string' ? value.length <= 500 : typeof value === 'number' ? Number.isFinite(value) : typeof value === 'boolean';
      if (!FIELD.test(key) || !ok) fail(`параметр ${key.slice(0, 40)} заполнен неверно`);
    }
  }
}
