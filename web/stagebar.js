// The stages of a task on its page (kinds.js; owner 2026-12-24): where it stands, and one button to the next stage. A tap on a stage goes there,
// forward or back.
const element = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };

// ctx: { onStage(stage), onFinish() — the last stage's button closes the task }. null — the kind has no stages.
export function stageBar(task, { onStage, onFinish }) {
  const kind = task.kindNow;
  const now = task.stageNow;
  if (!now) return null;
  const at = kind.stages.indexOf(now);
  const box = element('div', 'stage-box');
  const row = element('ol', 'stage-row');
  row.setAttribute('aria-label', `Этапы: ${kind.title}`);
  kind.stages.forEach((stage, index) => {
    const item = element('li', index < at ? 'past' : index === at ? 'now' : '');
    const node = element('button', 'stage-step', stage.title);
    node.type = 'button';
    if (index === at) node.setAttribute('aria-current', 'step');
    node.onclick = () => { if (index !== at) onStage(stage); };
    item.append(node);
    row.append(item);
  });
  const next = kind.stages[at + 1] ?? null;
  const go = element('button', 'primary stage-next', now.next || (next ? next.title : 'Готово'));
  go.type = 'button';
  go.onclick = () => (next ? onStage(next) : onFinish());
  box.append(row, go);
  return box;
}
