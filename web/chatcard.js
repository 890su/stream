// The open chat's task in the right panel (owner, 2026-12-30, docs/plans/2026-12-30-chat-task-panel-design.md): a card edited in place,
// like Doit.im — the fields as lines, the people with their roles, the subtasks, «Ход работы» and the report; no conversation (the
// centre has it). `chatRows` is pure, tested in node; taskdetails.js gives `chatCard` the parts it already draws.

// Always a line, empty or not; the rare ones only with a value, empty ones as words of «Ещё». `who`, `people` and `note` have
// sections of their own (the people, the description under the title).
const DAILY = ['start', 'due', 'remind', 'repeat', 'project'];
const RARE = ['kind', 'context', 'tags', 'priority', 'client', 'estimate'];

// chips (cardfields.js fieldChips) → { lines, more }.
export function chatRows(chips) {
  const byKey = new Map(chips.map((chip) => [chip.key, chip]));
  const offered = (chip) => chip && !(chip.fixed && chip.empty);
  const daily = DAILY.map((key) => byKey.get(key)).filter(offered);
  const rare = RARE.map((key) => byKey.get(key)).filter(offered);
  return { lines: [...daily, ...rare.filter((chip) => !chip.empty)], more: rare.filter((chip) => chip.empty) };
}
