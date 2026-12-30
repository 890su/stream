// The task line in the head of an open conversation (owner, 2026-12-02: moved here from the queue tile; 2026-12-30: the selected
// task, chattask.js): the link icon (a tap — link to a task or change the link, a long press or a right click — take it off),
// the «Готово» box, the selected task's title (a tap opens its card), then «Ещё X ⌄» that spreads the list of the chat's active
// tasks — each with its done box, its title (a tap selects it: the head, the right panel and what is written follow) and
// «remove the link», then a field «+ задача…»; with one task «+» instead of the count. With no task — the link icon and the field.
// Whether the list is spread is kept per conversation across redraws. A field taken into focus while words are typed in
// the input starts with them (CONCEPT.md §2.13).
import { icon } from './icons.js';
import { carriedTask } from './taskadd.js';
import { element } from './dom.js';

const spreadKeys = new Set(); // conversations whose list is spread

function button(className, onClick, label) {
  const node = element('button', className);
  node.type = 'button';
  if (label) { node.setAttribute('aria-label', label); node.title = label; }
  node.onclick = onClick;
  return node;
}

function iconButton(className, name, label, onClick) {
  const node = button(className, onClick, label);
  node.append(icon(name, `${className}-icon`));
  return node;
}

function doneBox(task, done) {
  const box = button('task-check', () => { box.classList.add('checked'); done(task); }, `Готово: ${task.title}`);
  box.append(element('span', 'task-check-ring'));
  return box;
}

function newField(conversation, create, typed = () => '') {
  const input = element('input', 'conv-newtask');
  input.placeholder = '+ задача…';
  input.maxLength = 120;
  input.enterKeyHint = 'done';
  input.setAttribute('aria-label', `Новая задача по чату «${conversation.title}»: название`);
  let carried = null; // { text, title, note } taken from the input
  input.onfocus = () => {
    const text = typed();
    if (input.value || !text) return;
    carried = { text, ...carriedTask(text, 120) };
    input.value = carried.title;
    input.setSelectionRange(input.value.length, input.value.length);
  };
  input.oninput = () => { if (!input.value.trim()) carried = null; }; // erased: another title, the words stay in the input
  input.onblur = () => { if (carried && input.value === carried.title) { input.value = ''; carried = null; } }; // left as it came
  input.onkeydown = (event) => {
    if (event.key !== 'Enter' || !input.value.trim()) return;
    event.preventDefault();
    const title = input.value.trim().slice(0, 120);
    const taken = carried;
    carried = null;
    input.value = '';
    input.blur();
    create(title, taken);
  };
  return input;
}

// The link icon: a tap — choose or change; a long press (touch) or a right click — take off what is linked.
function linkButton(task, { choose, unlink }) {
  let timer = null;
  let held = false;
  const clear = () => { clearTimeout(timer); timer = null; };
  const node = iconButton(`conv-link${task ? ' linked' : ''}`, 'link', task ? `Связь с задачей «${task.title}»: изменить (долгое нажатие — убрать)` : 'Связать с задачей',
    () => { if (held) { held = false; return; } choose(); });
  node.onpointerdown = (event) => {
    if (event.pointerType === 'mouse' || !task) return;
    held = false;
    timer = setTimeout(() => { timer = null; held = true; navigator.vibrate?.(10); unlink(); }, 450);
  };
  for (const name of ['pointerup', 'pointercancel', 'pointerleave']) node.addEventListener(name, clear);
  node.oncontextmenu = (event) => { event.preventDefault(); clear(); if (task) unlink(); };
  return node;
}

// `tasks` — the chat's active tasks, the selected one first (chattask.js chosenTasks); `guessed` — the first is the AI's
// choice («?»). `on` — { openTask(id), select(task), done(task), create(title, carried), typed(), chooseLink(), unlink(), unlinkTask(task) }.
export function chatTaskLine({ conversation, tasks, guessed = false, on }) {
  const box = element('div', 'chat-tasks-box');
  const key = conversation.key;
  const [first] = tasks;
  const draw = () => {
    const row = element('div', 'conv-taskrow');
    row.append(linkButton(first, { choose: on.chooseLink, unlink: on.unlink }));
    let list = null;
    if (!first) row.append(newField(conversation, on.create, on.typed));
    else {
      const title = button(`conv-task${guessed ? ' guessed' : ''}`, () => on.openTask(first.id), `Открыть задачу «${first.title}»`);
      title.textContent = `${first.title}${guessed ? ' ?' : ''}`;
      const open = spreadKeys.has(key);
      const toggle = () => { if (open) spreadKeys.delete(key); else spreadKeys.add(key); draw(); };
      row.append(doneBox(first, on.done), title);
      if (tasks.length > 1) {
        const count = button('conv-count', toggle);
        count.setAttribute('aria-expanded', String(open));
        count.setAttribute('aria-label', `Ещё задач: ${tasks.length - 1}`);
        count.append(element('span', 'conv-count-n', `Ещё ${tasks.length - 1}`), icon('chevron', 'conv-count-icon'));
        row.append(count);
      } else {
        const add = iconButton('conv-add', 'plus', 'Новая задача', () => { spreadKeys.add(key); draw(); box.querySelector('.conv-tasks .conv-newtask')?.focus(); });
        add.setAttribute('aria-expanded', String(open));
        row.append(add);
      }
      if (open) {
        list = element('div', 'conv-tasks');
        list.setAttribute('role', 'list');
        for (const task of tasks) {
          const line = element('div', 'conv-trow');
          line.setAttribute('role', 'listitem');
          if (task === first) line.setAttribute('aria-current', 'true');
          const text = button('conv-ttext', () => { spreadKeys.delete(key); draw(); on.select(task); }, `Обсуждать «${task.title}»`);
          text.textContent = task.title;
          line.append(doneBox(task, on.done), text, iconButton('conv-tunlink', 'unlink', `Убрать связь с задачей «${task.title}»`, () => on.unlinkTask(task)));
          list.append(line);
        }
        list.append(newField(conversation, on.create, on.typed));
      }
    }
    box.replaceChildren(...[row, list].filter(Boolean));
  };
  draw();
  return box;
}
