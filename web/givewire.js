// «Поручить» to a person of the tasks app wired to the app (givesheet.js, CONCEPT.md §2.16): `giving.people` — whom tasks may go to,
// `giving.open(task, user)` — a member of the task's project gets it at once (project app stage 2), anyone else through the window
// that shows what they will see. `system` is read when used: it is set up later.
import { giving } from './given.js';
import { clientFacts, openGiveSheet } from './givesheet.js';
import { refreshShared, sharedData } from './sharedstore.js';
import { makeTaskChange } from './shared.js';
import { personOf } from './contacts.js';
import { isNote } from './notes.js';

export function setupGiving({ feed, composer, notify, system }) {
  giving.people = () => sharedData().people;
  giving.open = (task, user = null) => {
    const people = giving.people();
    // A member of the task's project gets it at once: they are in the team, nothing to accept or to show first.
    const members = new Set((feed.projects().find((item) => item.id === task.project)?.members ?? []).map((member) => member.user));
    if (user && members.has(user)) {
      const name = people.find((person) => person.id === user)?.name ?? '';
      composer.queue(makeTaskChange(task.id, { op: 'update', roles: { executors: [`user:${user}`] } })).then(() => notify(`Исполнитель: ${name}`), (error) => notify(error.message));
      return;
    }
    const views = feed.taskViews(task.id);
    const notes = views.filter((view) => isNote(view) && !view.deleted).length;
    const counterparty = task.counterparty ? feed.counterparties().find((item) => item.id === task.counterparty) : null;
    const author = [task.roles?.counterparty, task.roles?.author, ...(task.roles?.members ?? [])].filter((party) => party && party !== 'me').map((party) => personOf(party, feed.people())).find(Boolean) ?? null;
    openGiveSheet(task, { people: user ? people.filter((person) => person.id === user) : people, types: feed.workTypes(), notes, messages: views.filter((view) => !isNote(view) && !view.deleted && !view.event.payload?.data?.comment).length,
      client: clientFacts({ counterparty, person: author }), myName: sharedData().name, notify,
      saveName: async (name) => { await system().call('/api/people/owner', { method: 'PUT', body: JSON.stringify({ name }) }); await refreshShared(); },
      save: (change) => composer.queue(makeTaskChange(task.id, change)).then(() => true, (error) => { notify(error.message); return false; }),
      saveNew: (change) => composer.queue(makeTaskChange(crypto.randomUUID(), change)).then(() => true, (error) => { notify(error.message); return false; }) });
  };
}
