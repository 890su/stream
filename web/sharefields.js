// A task given to a person of the tasks app (CONCEPT.md §2.16): for every field of `task_change` — whether the person sees it and where
// their change of it goes. The server's view (src/share/view.ts) and split (src/share/split.ts) and the client's own check (given.js) read
// this one table; a field of the contract without a line here fails test/share.test.ts, so a new one is decided, not leaked.
//   see:   'yes' — as it is · 'part' — only what view.ts lets through · 'no'
//   write: 'shared' — into the keeper's journal · 'own' — into the person's journal · 'no' — refused · 'drop' — left out silently
const fields = (names, see, write) => Object.fromEntries(names.split(' ').map((name) => [name, { see, write }]));

export const SHARE_FIELDS = {
  ...fields('title note due', 'yes', 'no'),
  ...fields('status items_add items_set items_remove items_order', 'yes', 'shared'),
  ...fields('works_set works_remove report share_set', 'part', 'shared'),
  ...fields('share', 'part', 'no'),
  ...fields('roles', 'part', 'drop'),
  // The person's own: when and where they take it, what they link to it. The keeper's are the keeper's.
  ...fields('start someday someday_year order priority context goal plan remind_at reminders estimate_min tags_add tags_remove project section parent after add remove keep resume_note waiting_for', 'no', 'own'),
  // The keeper's affairs.
  ...fields('trashed repeat counterparty template remote', 'no', 'no'),
  ...fields('op assignee person confidence processor reason proposal repeat_of kind offer draft unconfirmed proposed project_options alternatives counterparty_options counterparty_hint muted promise filed kind_id stage', 'no', 'drop'),
};
// What the person may set the shared status to; the rest is the keeper's (cancelled) or a place in one's own lists.
export const PERSON_STATUSES = ['todo', 'doing', 'waiting', 'review', 'done'];
export const REFUSED_WORDS = { title: 'название', note: 'описание', due: 'срок', repeat: 'повтор', counterparty: 'контрагента' };
