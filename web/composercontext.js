// Derives a new task from the current view and explicit filter equalities; ambiguous conditions require review.
import { addFields, defaultBox, carriedTask } from './taskadd.js';
import { parseQuick } from './quickparse.js';
import { applyView } from './viewstate.js';
import { personById } from './contactlinks.js';

export function taskFromView(text, { view = {}, filters = [], projects = [], contexts = [], people = [], config, off = [], now = new Date() }) {
  const filter = filters.find((item) => item.id === view.filter);
  const base = filter?.base ?? view;
  const carried = carriedTask(text);
  const parsed = parseQuick(carried.title, { now, projects, contexts, off });
  const fields = addFields(parsed.title || carried.title, base.box === 'scheduled' ? 'scheduled' : defaultBox(base), { now, project: base.where?.project, parsed, projects });
  if (carried.note) fields.note = carried.note;
  let ambiguous = Boolean((view.filter && !filter) || filter?.any?.length || base.where?.goal);
  for (const [field, value] of Object.entries(base.where ?? {})) {
    if (['project', 'context', 'counterparty'].includes(field)) fields[field] = value;
    else if (field === 'person' && value) {
      const person = personById(people, value); const point = person?.points?.[0];
      if (point) fields.roles.members = [point]; else ambiguous = true;
    }
  }
  if (base.box === 'waiting' && !parsed.start && !parsed.someday) fields.status = 'waiting'; // «Жду»: for whom is said in the task
  if (base.when === 'done' || base.when === 'cancelled') fields.status = base.when;
  if (base.whose && !['all', 'mine'].includes(base.whose)) ambiguous = true;
  for (const condition of filter?.all ?? []) {
    const target = config.task_fields[condition.field];
    if (!target || !['eq', 'includes'].includes(condition.op)) { ambiguous = true; continue; }
    if (target === 'tags_add') fields.tags_add = [...new Set([...(fields.tags_add ?? []), condition.value])];
    else { if (base.where?.[target] && base.where[target] !== condition.value) ambiguous = true; fields[target] = condition.value; }
  }
  if (base.box && !['inbox', 'today', 'tomorrow', 'next', 'someday', 'scheduled', 'waiting'].includes(base.box)) ambiguous = true;
  if (parsed.context && base.where?.context && parsed.context !== base.where.context) ambiguous = true;
  const candidate = { ...fields, id: 'draft', tags: fields.tags_add ?? [], messages: [], createdAt: now.toISOString(), updatedAt: now.toISOString(),
    filed: false, trashed: false, unconfirmed: false, report: { missing: [] } };
  // A day said in the words decides the box itself: the task goes there, whatever list is open.
  // «Запланировано» gives the first day it holds (boxes.js): said as well.
  const dated = Boolean(parsed.start || parsed.due || parsed.someday || base.box === 'scheduled');
  if (!ambiguous && (view.filter || !dated) && applyView([candidate], view, { now, projects, people, contexts, filters }).length !== 1) ambiguous = true;
  return { fields, ambiguous, dated };
}
