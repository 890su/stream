// Compare one exact Google source, then confirm a direction and selected fields.
import { contactSheet, node } from './contactprofile.js';

export async function reviewGoogle(source, person, copy, ctx) {
  const sheet = contactSheet('Сверить с Google');
  const body = sheet.body;
  const path = '/api/google/contacts/accounts/' + encodeURIComponent(copy.account) + '/sync';
  const telegram = [...new Set([...(person.telegramMatches ?? []).map((m) => m.key), ...(person.bound ?? [])]
    .filter((key) => /^tg:\d+$/.test(key)).map((key) => key.slice(3)))];
  const call = (action, fields = [], version) => ctx.google(path, {
    method: 'POST', body: JSON.stringify({ action, person: source.id, identity: copy.identity, telegram, fields, version }),
  });
  const result = node('div', 'profile-group');
  const status = node('p', 'system-detail', 'Читаю карточку Google…');
  status.setAttribute('role', 'status');
  body.append(node('strong', '', source.name), node('span', 'system-detail', copy.account), result, status);
  sheet.show();
  try {
    const { rows, version, writable } = await call('review');
    if (!rows.length) { status.textContent = 'Данные совпадают'; return; }
    const selected = new Set();
    const pull = node('button', 'link-button', 'Из Google в Stream');
    const push = node('button', 'primary', 'Из Stream в Google');
    const update = () => {
      pull.disabled = !selected.size;
      const telegramOnly = selected.size === 1 && selected.has('userDefined');
      const ids = rows.find((row) => row.key === 'userDefined');
      push.disabled = !selected.size || !writable || (telegramOnly && !ids.local.some((id) => !ids.remote.includes(id)));
    };
    result.append(node('p', 'system-detail', 'Выберите поля и направление. Выбранные списки заменяются целиком. В Google новые Telegram ID добавляются к существующим.'));
    for (const row of rows) {
      const field = node('label', 'profile-compare');
      const check = node('input', '');
      check.type = 'checkbox';
      check.onchange = () => { if (check.checked) selected.add(row.key); else selected.delete(row.key); update(); };
      const values = node('span', '', row.title);
      const show = (a) => a.filter(Boolean).join(row.key === 'names' ? ' ' : ' · ') || 'пусто';
      values.append(node('small', '', 'Stream · ' + show(row.local)), node('small', '', 'Google · ' + show(row.remote)));
      field.append(check, values);
      result.append(field);
    }
    const act = async (direction) => {
      const names = rows.filter((r) => selected.has(r.key)).map((r) => r.title).join(', ');
      if (!confirm((direction === 'push' ? 'Записать в Google' : 'Заменить в Stream') + ' · ' + copy.account + '\n' + source.name + '\n' + names + '?')) return;
      result.querySelectorAll('input,button').forEach((el) => { el.disabled = true; });
      status.textContent = 'Сохраняю…';
      try {
        await call(direction, [...selected], version);
        await sheet.close();
        ctx.refreshAccounts?.();
        ctx.notify(direction === 'push' ? 'Контакт в Google обновлён' : 'Данные Google сохранены в Stream');
      } catch (error) {
        status.textContent = error.message;
        result.querySelectorAll('input').forEach((el) => { el.disabled = false; });
        update();
      }
    };
    pull.onclick = () => act('pull');
    push.onclick = () => act('push');
    update();
    result.append(pull, push);
    status.textContent = writable ? '' : 'Сейчас доступно только чтение. В разделе «Система» откройте «Google Контакты» и разрешите запись для этого аккаунта.';
  } catch (error) { status.textContent = error.message; }
}
