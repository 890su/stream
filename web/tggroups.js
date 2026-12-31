// The groups of the owner's own Telegram account on the System screen (2026-12-31: groups without the bot): the session
// lists them (/api/telegram-user/<account>/groups), «Читать» / «Не читать» is the owner's choice and wins over the bot's
// rule; a group read through the bot without a choice says so. Read groups first, then by name; a filter over many.
import { element, button } from './dom.js';

// What a group's line says: read or not, and why when the bot decided it.
export function groupState(group) {
  if (group.read) return group.by_bot && !group.chosen ? 'читается · через бота' : 'читается';
  return group.by_bot && group.chosen ? 'не читается · выключено вами' : 'не читается';
}

// Groups whose name has the filter's words (case and ё ignored).
export function filterGroups(groups, text) {
  const fold = (value) => String(value ?? '').toLowerCase().replace(/ё/g, 'е');
  const words = fold(text).split(/\s+/).filter(Boolean);
  return words.length ? groups.filter((group) => words.every((word) => fold(group.title).includes(word))) : groups;
}

// A fold «Группы аккаунта»: the list is asked when opened. `call` — the System screen's authorised fetch.
export function groupsBlock({ account, call, notify }) {
  const box = element('details', 'system-journal');
  const summary = element('summary', 'picker-section', 'Группы аккаунта');
  const hint = element('p', 'system-detail', 'Какие группы Stream читает и куда можно писать от вашего имени. Бот для этого не нужен.');
  const list = element('div', 'tg-groups');
  box.append(summary, hint, list);
  let groups = null;
  let filter = '';

  const draw = () => {
    list.replaceChildren();
    if (!groups) { list.append(element('p', 'system-empty', 'Загружаем…')); return; }
    if (!groups.length) { list.append(element('p', 'system-empty', 'В аккаунте нет групп')); return; }
    if (groups.length > 8) {
      const input = element('input', 'tg-groups-filter');
      Object.assign(input, { type: 'search', placeholder: 'Найти группу', value: filter });
      input.setAttribute('aria-label', 'Найти группу');
      input.oninput = () => { filter = input.value; drawRows(); input.focus(); };
      list.append(input);
    }
    const rows = element('div', 'tg-groups-rows');
    list.append(rows);
    const drawRows = () => {
      rows.replaceChildren(...filterGroups(groups, filter).map((group) => {
        const row = element('div', 'system-row');
        row.append(element('span', '', group.title || group.chat_id), element('span', 'state', groupState(group)),
          button('link-button', group.read ? 'Не читать' : 'Читать', () => choose(group, !group.read)));
        return row;
      }));
    };
    drawRows();
  };

  async function choose(group, read) {
    try {
      await call(`/api/telegram-user/${account}/groups`, { method: 'POST', body: JSON.stringify({ chat_id: group.chat_id, title: group.title, read }) });
      Object.assign(group, { read, chosen: true });
      notify(read ? `«${group.title}» читается — новые сообщения придут в «Чат»` : `«${group.title}» больше не читается`);
      draw();
    } catch (error) { notify(error.message); }
  }

  box.addEventListener('toggle', async () => {
    if (!box.open || groups) return;
    draw();
    try { groups = (await call(`/api/telegram-user/${account}/groups`)).groups; }
    catch (error) { groups = null; list.replaceChildren(element('p', 'system-empty', error.message)); return; }
    draw();
  });
  return box;
}
