// A computer's task beside the list (docs/architecture/task-page.md, sidetask.js): `state.sideId` is drawn as the panel's base and
// the centre stays. From its page a person's card, a chat or another task open one step deeper in the same panel; each step keeps
// where it came from in `state.trail`, and ←, Alt+← or the mouse's back button return (paneltrail.js). Its head carries ⤢, ⚡ and ⋯;
// ↑ ↓ move to the next task of the list, Escape closes it. A part of details.js: `d` holds what is shared and the other parts' functions.
import { personById } from './contactlinks.js';
import { partyConversation } from './cardtalk.js';
import { isWide } from './layout.js';
import { sideFits, neighbour, shownTaskIds, markShown, bindSideKeys } from './sidetask.js';
import { backTo, setupTrailHead, bindBackKeys } from './paneltrail.js';
import { panelInputs } from './panelinput.js';
import { icon as drawIcon } from './icons.js';
import { personOf } from './contacts.js';

export function setupSideTask(d, state) {
  const { feed, composer, notify, writer, context, panel, body, heading, closeButton, directory } = d;

  // A task beside the list of a wide screen (sidetask.js), else the card over the centre; `whole` — the card anyway.
  const openTask = (id, { whole = false } = {}) => {
    const { mode, conversation } = context();
    if (whole || state.taskId || !sideFits({ wide: isWide(), mode, conversation })) { state.sideId = null; d.showTask(id); return; }
    state.sideId = id;
    state.current = null;
    state.base = null; // the panel opens at the task's top
    d.draw();
    markShown(state.sideId);
  };
  const closeSide = () => { if (!state.sideId) return; state.sideId = null; state.base = null; d.draw(); markShown(null); };
  // What a task's view on a computer adds (docs/plans/2026-12-24-desktop-task-tabs-prototype): a person's card one step deeper,
  // a task of the card, a subtask — deeper again; the input of its own (panelinput.js).
  const inputOf = panelInputs({ feed, composer, notify, writer });
  const sideCtx = (task, redraw) => ({
    onPerson: (party) => {
      const person = personOf(party, directory().people);
      const conversation = person ? null : partyConversation(party, feed.conversations());
      if (person) deeper(() => d.show({ kind: 'person', id: person.id }));
      else if (conversation) deeper(() => d.show({ kind: 'chat', id: conversation.key }));
      else notify('Карточки нет: у человека нет ни контакта, ни чата');
    },
    onTask: (id) => deeperTask(id),
    panelInput: inputOf(redraw),
  });
  // One step deeper: where it was is kept; a new choice on the left or in the list starts over (`openFresh`).
  // `task` — the task the panel showed as its base (an open chat's selected task has no `sideId`): the step is named by it.
  function deeper(go) { if (isWide()) state.trail = [...state.trail, { sideId: state.sideId, current: state.current, task: state.base?.kind === 'task' ? state.base.id : null }]; go(); }
  function deeperTask(id) {
    if (!isWide()) { openTask(id); return; }
    deeper(() => { state.sideId = id; state.current = null; state.base = null; d.draw(); markShown(id); });
  }
  function goBack(index) {
    const to = backTo(state.trail, index);
    if (!to) return;
    state.trail = to.trail;
    state.sideId = to.step.sideId;
    state.current = to.step.current;
    state.base = null;
    d.draw();
    markShown(state.taskId ? null : state.sideId);
  }
  // The name of a step behind: the task, the person, the firm.
  function stepTitle({ sideId, current: card, task = null }) {
    const id = sideId ?? task;
    if (card?.kind === 'person') return personById(directory().people, card.id)?.name ?? 'Контакт';
    if (card?.kind === 'counterparty') return directory().counterparties.find((item) => item.id === card.id)?.title ?? 'Организация';
    if (card?.kind === 'message') return 'Сообщение';
    if (card?.kind === 'chat') return feed.conversations().find((item) => item.key === card.id)?.title ?? 'Контакт';
    return (id && feed.task(id)?.title) || 'Начало';
  }
  const trailHead = setupTrailHead(panel, { onBack: (index) => goBack(index) });
  bindBackKeys({ active: () => isWide() && state.trail.length > 0, back: () => goBack() });
  // From the list, the left panel or a chat: the panel starts over.
  const openFresh = (id, options) => { state.trail = []; openTask(id, options); };
  bindSideKeys({ active: () => Boolean(state.sideId && !state.taskId && isWide()), close: closeSide,
    move: (step) => { const next = neighbour(shownTaskIds(), state.sideId, step); if (next) openTask(next); } });

  // A task beside the list (owner, 2026-12-24): ⚡ and ⋯ stand in the panel's head between «Задача» and ×, the checkbox and
  // the title have the row under it to themselves.
  // `id` — the task drawn: the one beside the list, or an open chat's selected task.
  function headTools(id = state.sideId) {
    d.clearHeadTools();
    const row = body.querySelector('.card-page-panel .card-title-row');
    if (!row) return;
    heading.replaceChildren(d.boxHead(id));
    // ⤢ — the same view in the centre (owner, 2026-12-24): the panel gives it up.
    const wide = Object.assign(document.createElement('button'), { type: 'button', className: 'icon-button card-wide', title: 'Открыть в центре' });
    wide.setAttribute('aria-label', 'Открыть в центре');
    wide.append(drawIcon('expand', 'ui-icon'));
    wide.onclick = () => { state.trail = []; state.sideId = null; d.showTask(id); };
    for (const node of [wide, row.querySelector(':scope > .card-now'), row.querySelector('.card-page-tools .card-menu')].filter(Boolean)) {
      node.classList.add('head-tool');
      closeButton.before(node);
    }
    row.querySelector('.card-page-tools')?.remove();
  }

  // The steps behind, over the panel (a wide screen only).
  const drawTrail = () => trailHead.draw(isWide() ? state.trail.map(stepTitle) : []);
  return { openTask, closeSide, sideCtx, deeper, deeperTask, openFresh, headTools, drawTrail };
}
