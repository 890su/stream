// What the centre derives from the journal (feed.js): the message views, tasks, projects, the directory, contexts,
// goals, reviews, own filters, the AI's proposals and questions, the conversation of each message. All of it depends
// only on the events, the outbox and the config — not on the filters, the mode or the clock — so it is built once per
// change of those and reused by every redraw in between (a tag tap, a mode switch, a scroll page). Pure: tested in node.
import { project, chains } from './projection.js';
import { foldTasks, tasksByMessage, questionsByMessage } from './taskfold.js';
import { questionOptions } from './question.js';
import { aiQuestionsByMessage } from './questions.js';
import { proposalsByMessage, proposalOptions } from './proposals.js';
import { recheckProposals } from './recheck.js';
import { foldPeople, foldCounterparties, markCounterparties } from './contacts.js';
import { foldContexts, markContexts } from './contexts.js';
import { foldWorkTypes } from './works.js';
import { foldProjects, markNext } from './projects.js';
import { markFamily } from './family.js';
import { foldKinds, markKinds } from './kinds.js';
import { foldGoals, markGoals } from './goals.js';
import { foldFilters } from './userfilters.js';
import { foldViews } from './listviews.js';
import { foldReviews } from './dayreview.js';
import { foldAllReviews } from './reviews.js';
import { conversationKeys } from './conversations.js';
import { isNote } from './notes.js';
import { rememberUsers } from './parties.js';
import { isProjectApp, projectAppModel, withKinds } from './projectapp.js';
import { projectReaders } from './projectaccess.js';

// The model of `events` (the cached journal, an array) and `queued` (outbox entries, their events shown as pending).
// `shared` — the tasks others gave me (sharedstore.js): their comments come as events, their state as the ground my own plans lie on.
export function buildModel(events, queued, limits = {}, shared = null) {
  const pending = new Map(queued.map((entry) => [entry.event.id, entry]));
  const byId = new Map(events.map((event) => [event.id, event]));
  const given = shared?.tasks ?? [];
  for (const task of given) for (const event of task.comments ?? []) if (!byId.has(event.id)) byId.set(event.id, event);
  for (const entry of queued) byId.set(entry.event.id, entry.event);
  const all = [...byId.values()];
  const projected = project(all, new Set(pending.keys()));
  let tasks = foldTasks(all, { filedTemplates: limits.tasks?.filed_templates ?? [], given: given.map(({ comments: _comments, ...task }) => task), pending: new Set(pending.keys()) });
  const commented = new Map(tasks.map((task) => [task.id, task]));
  for (const event of all) {
    const comment = event.payload?.data?.comment;
    if (!comment) continue;
    if (comment.name) rememberUsers([{ id: event.author.slice('contact:user:'.length), name: comment.name }]); // one who left is still named
    const task = commented.get(comment.task);
    if (task && !task.messages.includes(event.id)) task.messages.push(event.id);
  }
  rememberUsers(shared?.people ?? []);
  // The AI triage switched off on «Система» (owner, 2026-12-01): what it made and I have not confirmed is not shown.
  const aiOff = limits.ai_triage === false;
  if (aiOff) tasks = tasks.filter((task) => !task.unconfirmed);
  let projects = foldProjects(all);
  const people = foldPeople(all);
  for (const { id, contact } of shared?.people ?? []) {
    const person = contact && people.find((item) => item.id === contact || item.sources?.some((source) => source.id === contact));
    if (person) { person.user = id; person.points = [...person.points, `user:${id}`]; } // their card knows the tasks given to them
  }
  // Resolve note chips and filters to the main card without rewriting the source ids in the journal.
  const aliases = new Map(people.flatMap((p) => (p.sources ?? []).map((part) => [part.id, p.id])));
  if (aliases.size) for (const view of projected) if (view.refs?.people?.length) {
    view.sourcePeople = view.refs.people.map((id) => ({ id, main: aliases.get(id) ?? id }));
    view.refs = { ...view.refs, people: [...new Set(view.sourcePeople.map((item) => item.main))] };
  }
  const counterparties = foldCounterparties(all);
  markCounterparties(tasks, counterparties);
  const contexts = foldContexts(all, limits.contexts ?? []);
  markContexts(tasks, contexts);
  const workTypes = foldWorkTypes(all, limits.works?.types ?? []);
  markFamily(tasks); // subtasks with their tasks, before the boxes and the lists read them
  markNext(tasks, projects); // next actions of projects for «Сегодня»; project titles for rows
  let kinds = foldKinds(all, limits.kinds ?? []);
  markKinds(tasks, kinds, projects); // the stage each task is on
  const goals = foldGoals(all);
  markGoals(tasks, goals, projects);
  // The tasks app has no personal layer (projectapp.js): the given tasks in «Поручено мне», nothing of one's own.
  if (isProjectApp(limits)) {
    ({ tasks, projects } = projectAppModel(tasks, shared, { ownTasks: (limits.app.features ?? []).includes('own_tasks') })); // app.js keeps it the effective list
    kinds = withKinds(kinds, shared);
    markNext(tasks, projects); // the projects' titles on the rows
    markKinds(tasks, kinds, projects); // the stages by the keeper's kinds
  } else if (projects.some((item) => item.members?.length)) {
    const projectById = new Map(projects.map((item) => [item.id, item]));
    for (const task of tasks) task.readers = projectReaders(task, projectById); // who of the app reads my comments in it (given.js readerIds)
  }
  const byMessage = tasksByMessage(tasks);
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  const questions = aiOff ? new Map() : questionsByMessage(all);
  const proposals = aiOff ? new Map() : proposalsByMessage(all); // the AI's proposals wait for the owner (proposals.js)
  for (const view of projected) {
    view.taskIds = byMessage.get(view.id) ?? [];
    view.question = proposalOptions(view, proposals.get(view.id), tasksById) ?? questionOptions(view, questions.get(view.id), tasksById);
  }
  const live = projected.filter((view) => !view.deleted);
  return {
    pending, projected, aiOff, projectApp: isProjectApp(limits), tasks, tasksById, projects, people, counterparties, contexts, workTypes, kinds, goals,
    reviews: foldReviews(all), parts: foldAllReviews(all), filters: foldFilters(all), listViews: foldViews(all), proposals,
    asked: aiOff ? new Map() : aiQuestionsByMessage(all), // the AI's questions (v21 `ask`) hold their conversations in the queue
    rechecks: recheckProposals(all),
    views: new Map(projected.map((view) => [view.id, view])),
    allChains: chains(live, isNote), // archived topics hide all their messages (feed.js)
    convKeys: conversationKeys(projected, { tasksById }), // all views: a note keeps its conversation when its parent is archived
  };
}

// The key of what a model was built from: the journal's generation (db.js), the outbox (ids, failures), the config and
// the day (a project that starts today becomes active: markNext).
export const modelKey = (generation, queued, limits = {}, day = new Date().toDateString(), shared = 0) => [generation, shared, day, limits.ai_triage === false,
  ...queued.map((entry) => `${entry.event.id}${entry.error ? '!' : ''}`)].join('|');

// A model kept between redraws: `get(events(), generation, queued, limits)` rebuilds only when the key changes.
// `events` is a function, so an unchanged journal is not even copied. `limits` of another identity — a new config —
// rebuilds too.
export function createModelCache() {
  let key = null;
  let config = null;
  let model = null;
  return {
    get(events, generation, queued, limits, shared = null) {
      const next = modelKey(generation, queued, limits, undefined, shared?.generation);
      if (!model || next !== key || limits !== config) { model = buildModel(events(), queued, limits, shared?.data); key = next; config = limits; }
      return model;
    },
    drop() { model = null; },
  };
}
