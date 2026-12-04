// Shows AI proofreading, tone and translation choices with a preview and stale-draft-safe explicit apply.
import { popup } from './plusmenu.js';
export function setupAIEditor({ button, composer, config, talk, on, contextActions = () => [] }) {
  const dialog = document.createElement('dialog'); dialog.className = 'ai-editor'; dialog.setAttribute('aria-label', 'ИИ-редактор');
  const window_ = popup(dialog);
  const title = document.createElement('h2'); title.textContent = 'ИИ-редактор';
  const tabs = document.createElement('div'); tabs.className = 'ai-tabs'; tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', 'Обработка текста');
  const controls = document.createElement('div'); controls.className = 'ai-controls';
  const label = (text, control) => { const node = document.createElement('label'); node.append(control, text); return node; };
  const proofread = document.createElement('input'); proofread.type = 'checkbox'; proofread.checked = true;
  const emoji = document.createElement('input'); emoji.type = 'checkbox';
  const style = document.createElement('select'); style.setAttribute('aria-label', 'Стиль текста');
  const language = document.createElement('select'); language.setAttribute('aria-label', 'Язык перевода');
  const options = (select, items, first) => {
    for (const item of [{ id: '', title: first }, ...items]) { const option = document.createElement('option'); option.value = item.id; option.textContent = item.title; select.append(option); }
  };
  options(style, config.ai.styles, 'Без изменения стиля'); options(language, config.ai.languages, 'Без перевода');
  const proofBox = label('Исправить ошибки', proofread); const emojiBox = label('Добавить эмодзи', emoji);
  controls.append(proofBox, style, language, emojiBox);
  const preview = document.createElement('textarea'); preview.className = 'ai-preview'; preview.readOnly = true; preview.setAttribute('aria-label', 'Предпросмотр текста ИИ');
  const error = document.createElement('p'); error.className = 'ai-error'; error.setAttribute('role', 'status');
  const actions = document.createElement('div'); actions.className = 'ai-actions';
  const action = (text, run) => { const node = document.createElement('button'); node.type = 'button'; node.className = 'link-button'; node.textContent = text; node.onclick = run; actions.append(node); return node; };
  let original = ''; let output = ''; let generation = 0;
  const update = () => { generation++; process.disabled = !original.trim(); output = ''; apply.disabled = true; preview.value = original; error.textContent = ''; };
  for (const node of [style, language, proofread, emoji]) node.onchange = update;
  for (const [id, text] of [['fix', 'Исправить'], ['style', 'Стиль'], ['translate', 'Перевести']]) {
    const tab = document.createElement('button'); tab.type = 'button'; tab.textContent = text;
    tab.onclick = () => { for (const other of tabs.children) other.setAttribute('aria-pressed', String(other === tab));
      style.hidden = id !== 'style'; language.hidden = id !== 'translate'; proofBox.hidden = id !== 'fix';
      if (id === 'translate' && !language.value) language.value = 'auto'; update();
    };
    tabs.append(tab);
  }
  async function request(mode) {
    const ticket = ++generation; process.disabled = true; error.textContent = 'Обрабатываю…';
    try {
      const text = await on.request(mode, { proofread: proofread.checked, style: style.value || undefined, language: language.value || undefined, emojify: emoji.checked }, original);
      if (!dialog.open || ticket !== generation) return;
      output = text; preview.value = text; apply.disabled = false; error.textContent = '';
    } catch (reason) { if (ticket === generation) error.textContent = reason.message; }
    finally { if (ticket === generation) process.disabled = false; }
  }
  action('Отмена', () => window_.close());
  const suggest = action('Подсказать ответ', () => request('reply'));
  const process = action('Обработать', () => request('transform'));
  const apply = action('Применить', async () => {
    if (composer.typed() !== original) { error.textContent = 'Черновик изменился — откройте ИИ-редактор заново'; apply.disabled = true; return; }
    await window_.close(); composer.replaceText(output);
  });
  const context = document.createElement('details');
  const summary = document.createElement('summary'); summary.textContent = 'Действия с чатом и задачей';
  const contextButtons = document.createElement('div'); contextButtons.className = 'ai-actions'; context.append(summary, contextButtons);
  dialog.append(title, tabs, controls, preview, error, actions, context); document.body.append(dialog);
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); window_.close(); });
  dialog.addEventListener('close', () => { generation++; });
  const open = () => {
    if (dialog.open) return;
    original = composer.typed(); output = ''; error.textContent = ''; process.disabled = !original.trim(); suggest.hidden = !talk();
    const items = contextActions(); context.hidden = !items.length; context.open = false;
    contextButtons.replaceChildren(...items.map((item) => {
      const node = document.createElement('button'); node.type = 'button'; node.className = 'link-button'; node.textContent = item.title;
      node.onclick = async () => { await window_.close(); item.run(); }; return node;
    }));
    apply.disabled = true; preview.value = original; window_.show(); tabs.firstElementChild.click();
  };
  button.onclick = open;
  return { open, close: () => dialog.open && window_.close() };
}
