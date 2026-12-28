// Manage account-specific copies of one original record without touching other sources.
import { node, editProfile } from './contactprofile.js';
import { reviewGoogle } from './contactsync.js';
import { sourceCards } from './contactlinks.js';

function action(text, run, cls = '') {
  const button = node('button', 'link-button ' + cls, text);
  button.onclick = run;
  return button;
}

export function accountPanel(person, ctx) {
  const panel = node('section', 'person-accounts');
  for (const source of sourceCards(person)) {
    const group = node('div', 'person-account-group');
    if (person.sources) {
      group.append(node('h4', 'person-label', source.name), action('Изменить эту запись', () => editProfile(source, ctx)));
    }
    const status = node('p', 'person-caption', 'Проверяю подключение…');
    const slots = node('div', '');
    group.append(status, slots);
    panel.append(group);
    const copies = (source.google ?? []).filter((c) => !c.deleted);
    const endpoint = (email) => '/api/google/contacts/accounts/' + encodeURIComponent(email);
    async function run(email, data) {
      const where = data.target ? 'из ' + email + ' в ' + data.target : 'из ' + email;
      if (data.action !== 'create') {
        const move = data.action === 'move';
        if (!confirm((move ? 'Перенести' : 'Удалить') + ' «' + source.name + '» ' + where + '?\n' +
          (move ? 'После проверки новой копии исходная запись будет удалена.' : 'В Stream и других аккаунтах контакт останется.'))) return;
        data.confirm = true;
      }
      slots.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      status.textContent = 'Обновляю Google Контакты…';
      try {
        await ctx.google(endpoint(email) + '/copy', { method: 'POST', body: JSON.stringify({ ...data, person: source.id }) });
        ctx.notify(data.action === 'delete' ? 'Копия удалена из ' + email : 'Сохранено в ' + (data.target ?? email));
        status.textContent = 'Обновляю карточку…';
      } catch (error) {
        status.textContent = error.message;
        slots.querySelectorAll('button').forEach((b) => { b.disabled = false; });
        ctx.notify(error.message);
      }
    }
    function draw(accounts, warning) {
      const free = accounts.filter((a) => a.writable && !a.queued && !copies.some((c) => c.account === a.email));
      slots.replaceChildren();
      status.textContent = warning || (copies.length ? 'Изменения синхронизируются с аккаунтами, где разрешена запись.' : 'Контакт хранится в Stream.');
      for (const copy of copies) {
        const account = accounts.find((a) => a.email === copy.account);
        const row = node('div', 'person-account');
        const detail = !account ? 'Нет подключения' : account.issue || account.error || (account.queued ? 'Ожидает записи'
          : account.writable ? 'Синхронизация в обе стороны' : 'Только чтение');
        row.append(node('strong', '', copy.account), node('p', 'person-caption', detail));
        if (account) row.append(action(account.issue ? 'Разобрать расхождение' : 'Сверить с Google', () => reviewGoogle(source, person, copy, { ...ctx, refreshAccounts: load })));
        if (account?.writable) {
          if (free.length) {
            const move = node('details', 'person-move');
            move.append(node('summary', '', 'Перенести в другой аккаунт'));
            for (const to of free) move.append(action(to.email, () => run(copy.account, { action: 'move', identity: copy.identity, target: to.email })));
            row.append(move);
          }
          row.append(action('Удалить из этого аккаунта', () => run(copy.account, { action: 'delete', identity: copy.identity }), 'person-danger'));
        }
        slots.append(row);
      }
      for (const account of accounts.filter((a) => a.queued && !copies.some((c) => c.account === a.email))) {
        slots.append(node('p', 'person-caption', account.email + ' · ' + (account.issue || 'Ожидает создания')));
      }
      if (free.length) slots.append(node('h4', 'person-label', copies.length ? 'Добавить копию' : 'Сохранить в Google'));
      for (const to of free) slots.append(action('Создать в ' + to.email + (to.primary ? ' · основной' : ''), () => run(to.email, { action: 'create' })));
      if (!warning && !accounts.some((a) => a.writable)) slots.append(node('p', 'person-caption', 'Разрешите запись в «Настройках» → «Google Контакты».'));
      const removed = new Set((source.google ?? []).filter((c) => c.deleted).map((c) => c.account));
      for (const email of removed) if (!copies.some((c) => c.account === email)) {
        slots.append(node('p', 'person-caption', email + ' · копия удалена'));
      }
    }
    const load = async () => {
      if (!ctx.googleStatus) return;
      try {
        const { accounts } = await ctx.googleStatus(source.id);
        draw(accounts);
        if (accounts.some((a) => a.queued && !a.issue) && panel.isConnected && ctx.retryMs) {
          setTimeout(() => { if (panel.isConnected && !panel.hidden) void load(); }, ctx.retryMs);
        }
      } catch (error) { draw([], error.message); }
    };
    void load();
  }
  return panel;
}
