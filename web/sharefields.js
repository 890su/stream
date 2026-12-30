// A task given to a person of the tasks app (CONCEPT.md §2.16): for every field of `task_change` — whether the person sees it and where
// their change of it goes. The server's view (src/share/view.ts) and split (src/share/split.ts) and the client's own check (given.js) read
// this one table; a field of the contract without a line here fails test/share.test.ts, so a new one is decided, not leaked.
//   see:   'yes' — as it is · 'part' — only what view.ts lets through · 'no'
//   write: 'shared' — into the keeper's journal · 'own' — into the person's journal · 'no' — refused · 'drop' — left out silently
const fields = (names, see, write) => Object.fromEntries(names.split(' ').map((name) => [name, { see, write }]));

export const SHARE_FIELDS = {
  ...fields('title note due', 'yes', 'no'),
  ...fields('status outcome items_add items_set items_remove items_order', 'yes', 'shared'), // outcome — how a closed task went (2026-12-30)
  ...fields('works_set works_remove report share_set', 'part', 'shared'),
  // When to take it on is the task's, seen by both (owner, 2026-12-25: everything of a given task is shared; design 2026-12-25-tasks-app-manager).
  ...fields('start someday someday_year priority', 'yes', 'shared'),
  ...fields('share', 'part', 'no'),
  ...fields('roles', 'part', 'drop'),
  // The person's own: when and where they take it, what they link to it. The keeper's are the keeper's.
  ...fields('order context goal plan remind_at reminders estimate_min tags_add tags_remove project section parent after add remove keep resume_note waiting_for', 'no', 'own'),
  // The keeper's affairs.
  ...fields('trashed repeat counterparty template remote execution', 'no', 'no'),
  ...fields('op assignee person confidence processor reason proposal repeat_of kind offer draft unconfirmed proposed project_options alternatives counterparty_options counterparty_hint muted promise filed kind_id stage', 'no', 'drop'),
};
// What the person may set the shared status to; the rest is the keeper's (cancelled) or a place in one's own lists.
export const PERSON_STATUSES = ['todo', 'doing', 'waiting', 'review', 'done'];
export const REFUSED_WORDS = { title: 'название', note: 'описание', due: 'срок', repeat: 'повтор', counterparty: 'контрагента' };

// A task the person sees as a member of its project (project app design 2026-12-25, stage 2): who may change what, into the keeper's journal.
//   'maker' — a member with «Все задачи», or the one who made the task · 'all' — a member with «Все задачи» · 'doer' — its executor or «Все задачи»
//   'own' — into the person's own journal · 'roles' — the executors: members of the project (or oneself with «Только свои»). Not here — refused,
//   but for what SHARE_FIELDS drops silently. `project` and `trashed` stay the keeper's: a task is not moved out or deleted by a member.
const rules = (names, write) => Object.fromEntries(names.split(' ').map((name) => [name, write]));
export const PROJECT_FIELDS = {
  ...rules('title note due', 'maker'),
  ...rules('section', 'all'),
  ...rules('kind_id stage start someday someday_year priority status outcome items_add items_set items_remove items_order works_set works_remove report', 'doer'),
  ...rules('remind_at reminders add remove', 'own'), // `add`/`remove` — a note «Только мне» joins the task in one's own journal
  ...rules('roles', 'roles'),
};
