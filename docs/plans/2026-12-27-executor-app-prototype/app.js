// Wires the isolated clickable prototype, local forms and simulated notification actions without network access.
(() => {
  const D = globalThis.ExecutorDemo;
  const state = { orders: D.createFixtures(Date.now()), section: 'inbox', project: 'by', selected: 'Д-101', open: null, filter: 'main' };
  const $ = (id) => document.getElementById(id);
  const sheet = $('sheet');
  const current = () => {
    const selected = state.orders.find((o) => o.id === state.selected && o.state === 'today');
    return selected ?? D.activeOrders(state.orders)[0] ?? null;
  };
  let toastTimer;
  function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4200); }
  function draw() {
    D.due(state.orders, Date.now());
    const inProject = state.orders.filter((o) => o.project === state.project);
    $('navigation').innerHTML = D.sections.map((s) => `<button data-section="${s.id}" class="nav-item ${state.section === s.id ? 'on' : ''}" ${state.section === s.id ? 'aria-current="page"' : ''}><span class="nav-icon">${s.icon}</span><span>${s.title}</span><b>${inProject.filter((o) => D.inSection(o, s.id) && !o.declined).length}</b></button>`).join('');
    const active = current();
    $('active').innerHTML = D.renderActive(active, D.activeOrders(state.orders).filter((o) => o.id !== active?.id).length);
    $('phone').innerHTML = D.renderPhone(active);
    if (state.open) {
      const order = state.orders.find((o) => o.id === state.open);
      $('content').innerHTML = D.renderDetails(order); return;
    }
    const section = D.sections.find((s) => s.id === state.section);
    let rows = inProject.filter((o) => D.inSection(o, state.section));
    if (state.section === 'inbox') rows = rows.filter((o) => state.filter === 'declined' ? o.declined : !o.declined);
    if (state.section === 'done') rows = rows.filter((o) => state.filter === 'cancelled' ? o.state === 'cancelled' : state.filter === 'all' || o.state === 'done');
    let filters = '';
    if (state.section === 'inbox') filters = `<div class="filters">${D.btn('Доступные', 'filter_main', '', state.filter !== 'declined' ? 'selected' : '')}${D.btn('Мои отказы', 'filter_declined', '', state.filter === 'declined' ? 'selected' : '')}</div>`;
    if (state.section === 'done') filters = `<div class="filters">${D.btn('Выполненные', 'filter_main', '', state.filter === 'main' ? 'selected' : '')}${D.btn('Отменённые', 'filter_cancelled', '', state.filter === 'cancelled' ? 'selected' : '')}${D.btn('Все', 'filter_all', '', state.filter === 'all' ? 'selected' : '')}</div>`;
    const head = `<div class="page-heading"><div><p class="eyebrow">${D.esc(D.projects[state.project])} / Исполнитель</p><h1>${section.title} <span>${rows.length}</span></h1><p class="subtitle">${section.hint}</p></div>${D.btn('↪ Из сообщения', 'share_example', '', 'share-button')}</div>${filters}`;
    let content = '';
    if (['inbox', 'today'].includes(state.section)) {
      for (const [mode, title, icon] of [['remote', 'Удалёнка', '⌘'], ['field', 'Выезд', '↗']]) {
        const group = rows.filter((o) => o.mode === mode).sort((a, b) => Number(b.working) - Number(a.working) || Number(b.urgent) - Number(a.urgent));
        content += `<section class="order-group"><h2><span>${icon}</span>${title}<b>${group.length}</b></h2>${group.map(D.renderCard).join('') || '<div class="empty-group">Пока нет заявок</div>'}</section>`;
      }
    } else {
      rows.sort((a, b) => state.section === 'scheduled' ? a.scheduledAt - b.scheduledAt : (b.closedAt ?? b.waitingAt) - (a.closedAt ?? a.waitingAt));
      content = rows.map(D.renderCard).join('') || '<div class="empty"><span>✓</span><h2>Здесь пока пусто</h2><p>Заявки появятся после соответствующего действия.</p></div>';
    }
    $('content').innerHTML = head + content;
  }
  function modal(title, body, kind, id = '', save = 'Сохранить') {
    if (sheet.open) sheet.close();
    $('sheet-form').dataset.kind = kind; $('sheet-form').dataset.id = id;
    $('sheet-content').innerHTML = `<div class="sheet-heading"><h2>${D.esc(title)}</h2>${D.btn('×', 'close', '', 'icon-button')}</div>${body}${save ? `<div class="sheet-footer">${D.btn('Отмена', 'close')}<button type="submit" class="primary">${save}</button></div>` : ''}`;
    sheet.showModal();
    sheet.querySelector('input:not([type=hidden]), textarea, select, button')?.focus();
  }
  function perform(id, action, data = {}) {
    const o = state.orders.find((o) => o.id === id);
    if (!o || !D.apply(o, action, data)) { toast('Действие сейчас недоступно'); return; }
    if (['accept', 'resume', 'warranty', 'field'].includes(action)) state.selected = o.id;
    if (action === 'accept') { state.section = 'today'; state.open = null; toast(o.mode === 'remote' ? 'Заявка принята · таймер уже идёт' : 'Выезд принят · оплата времени вручную'); }
    else if (action === 'decline') toast('Изменён только ваш ответ. Заявка остаётся свободной.');
    else if (action === 'availability') toast('Доступность отмечена · заявка не забронирована');
    else if (action === 'client_reply') toast('Есть ответ клиента · таймер не запущен');
    else toast('Сохранено в макете');
    draw();
  }
  const textField = (label, placeholder = '', name = 'text') => `<label>${label}<textarea name="${name}" required placeholder="${D.esc(placeholder)}" rows="3"></textarea></label>`;
  function action(name, id) {
    const o = state.orders.find((o) => o.id === id);
    if (name.startsWith('filter_')) { state.filter = name.slice(7); draw(); return; }
    if (['pause', 'resume'].includes(name) && sheet.open && $('sheet-form').dataset.kind === 'finish') {
      perform(id, name);
      sheet.querySelector('.finish-timer').innerHTML = `${o.working ? 'Учёт продолжается' : 'На паузе'} ${D.btn(o.working ? 'Ⅱ Пауза' : '▶ Продолжить', o.working ? 'pause' : 'resume', id)}`;
      return;
    }
    if (['accept', 'pause', 'resume', 'decline', 'return_today', 'client_reply', 'warranty', 'field'].includes(name)) {
      if (sheet.open) sheet.close(); perform(id, name); return;
    }
    switch (name) {
      case 'open': if (sheet.open) sheet.close(); state.open = id; state.selected = o.state === 'today' ? id : state.selected; draw(); break;
      case 'back': state.open = null; draw(); break;
      case 'close': sheet.close(); break;
      case 'phone': modal('Уведомление телефона', D.renderPhone(current()), 'preview', '', null); break;
      case 'help': modal('Как проверить макет', '<p>Переключайте пять разделов: пульт активной работы остаётся на месте. Примите удалённую заявку — таймер запустится сразу. Проверьте кнопки уведомления, отчёт, подзадачи и ожидание.</p><p>Все данные вымышленные. На сервер и телефон ничего не отправляется. Перезагрузка возвращает исходные примеры.</p>', 'preview', '', null); break;
      case 'active_list': modal('Работы с открытыми интервалами', D.activeOrders(state.orders).map((x) => D.btn(`${D.esc(x.id)} · ${D.esc(x.title)}`, 'open', x.id, 'menu-row')).join(''), 'preview', '', null); break;
      case 'availability': modal('Могу через', `<p class="muted">Это ответ, а не принятие заявки.</p><label>Когда можете<select name="text">${D.availability.map((v) => `<option>${v}</option>`).join('')}</select></label>`, name, id, 'Отметить'); break;
      case 'report': modal('Записать работу', textField('Что сделано', 'Проверил подключение, настроил доступ…'), name, id, 'Добавить в ход работы'); break;
      case 'subtask': modal('Добавить подзадачу', textField('Что нужно сделать', 'Проверить резервное копирование') + '<label class="check"><input type="checkbox" name="done">Уже выполнена</label>', name, id, 'Добавить'); break;
      case 'schedule': {
        const tomorrow = new Date(Date.now() + 86400000); tomorrow.setMinutes(0, 0, 0);
        const value = new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        modal('Запланировать', `<p class="muted">Работа будет приостановлена; исполнитель сохраняется. В макете — время этого компьютера.</p><label>Начало<input type="datetime-local" name="at" required value="${value}"></label>`, name, id, 'Отложить'); break;
      }
      case 'wait': modal('Жду клиента', textField('Что ждём?', 'Клиент должен прислать доступ') + '<p class="muted">Таймер остановится. Ответ клиента будет отмечен, возвращение в Сегодня — вручную.</p>', name, id, 'В ожидание'); break;
      case 'cancel': modal('Отменить заявку', textField('Причина отмены', 'Почему работа больше не нужна?') + '<p class="muted">Отменяется вся заявка. Чтобы вернуть её другим исполнителям, выберите «Отказаться».</p>', name, id, 'Подтвердить отмену'); break;
      case 'release': modal('Отказаться от принятой заявки', '<p>Она вернётся в общие входящие. История и записи сохранятся.</p>', name, id, 'Вернуть в очередь'); break;
      case 'finish': modal('Завершить работу', `<p class="muted">${D.esc(o.id)} · ${D.esc(o.title)}</p>${o.working ? `<div class="finish-timer">Учёт продолжается ${D.controls(o, true).replace(/<button[^>]*data-action="finish"[\s\S]*?<\/button>/, '')}</div>` : ''}` + textField('Итоговый отчёт', 'Что сделано и какой результат?') + (o.mode === 'field' ? '<label>Оплачиваемое время выезда, мин<input name="billable" type="number" min="0" required placeholder="Можно 0"></label>' : '') + (o.items.some((x) => !x.done) ? '<label class="check"><input type="checkbox" name="parts_checked" required>Есть незавершённые подзадачи. Подтверждаю завершение заявки.</label>' : ''), name, id, 'Завершить'); break;
      case 'more': {
        const options = [['Записать работу', 'report'], ['Добавить подзадачу', 'subtask'], ['Запланировать', 'schedule'], ['Жду клиента', 'wait'], ...(o.mode === 'remote' ? [['Необходим выезд', 'field']] : []), ['Отказаться · вернуть в очередь', 'release'], ['Отменить заявку', 'cancel']];
        modal('Действия по ' + id, options.map(([label, code]) => D.btn(label, code, id, 'menu-row' + (code === 'cancel' ? ' danger' : ''))).join(''), 'preview', id, null); break;
      }
      case 'create': case 'share_example': {
        const shared = name === 'share_example';
        modal(shared ? 'Заявка из сообщения' : 'Новая заявка', `<p class="muted">Проект: ${D.esc(D.projects[state.project])}</p>
          ${shared ? '<div class="source-example"><small>Пример пересланного сообщения</small><p>Не работает тестовый принтер. Контакт — Тестовый контакт Г, Учебная организация.</p></div><p class="muted">Ниже — образец результата нормализации. Настоящий разбор мессенджеров в макет не подключён.</p>' : ''}
          <label>Задача<input name="title" required value="${shared ? 'Не работает тестовый принтер' : ''}" placeholder="Что нужно сделать?"></label>
          <label>Описание / исходное сообщение<textarea name="description" rows="2">${shared ? 'Не работает тестовый принтер. Проверить подключение.' : ''}</textarea></label>
          <div class="form-row"><label>Вид работы<select name="mode"><option value="remote">Удалёнка</option><option value="field">Выезд</option></select></label><label>Срочность<select name="urgent"><option value="false">Обычная</option><option value="true">Срочная</option></select></label></div>
          <label>Контакт<input name="client" value="${shared ? 'Тестовый контакт Г' : ''}" placeholder="Имя клиента"></label>
          <label>Контрагент<input name="company" value="${shared ? 'Учебная организация' : ''}" placeholder="Организация или частный клиент"></label>
          <label>После добавления<select name="destination"><option value="inbox">В общие входящие</option><option value="today">Взять себе в работу</option></select></label>`, 'create', '', 'Добавить заявку'); break;
      }
    }
  }
  document.addEventListener('click', (event) => {
    const nav = event.target.closest('[data-section]');
    if (nav) { state.section = nav.dataset.section; state.filter = 'main'; state.open = null; draw(); return; }
    const button = event.target.closest('[data-action]');
    if (button) { event.preventDefault(); action(button.dataset.action, button.dataset.id); }
    if (event.target.closest('.brand')) { event.preventDefault(); state.section = 'inbox'; state.open = null; draw(); }
  });
  document.addEventListener('change', (event) => {
    if (event.target.id === 'project') { state.project = event.target.value; state.open = null; draw(); }
    if (event.target.matches('[data-item]')) perform(event.target.dataset.id, 'toggle_item', { index: Number(event.target.dataset.item) });
  });
  $('sheet-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target, data = new FormData(form), kind = form.dataset.kind, id = form.dataset.id;
    if (kind === 'preview') return;
    if (kind === 'create') {
      const o = { ...D.createFixtures(Date.now())[1], id: `Д-${109 + state.orders.length - 8}`, project: state.project,
        title: data.get('title').trim(), description: data.get('description'), client: data.get('client'), company: data.get('company'),
        mode: data.get('mode'), urgent: data.get('urgent') === 'true', state: 'inbox', history: [], reports: [], items: [], availability: '' };
      state.orders.push(o); state.section = 'inbox'; state.filter = 'main'; state.open = null; sheet.close();
      if (data.get('destination') === 'today') perform(o.id, 'accept'); else { draw(); toast('Заявка добавлена в общие входящие макета'); }
      return;
    }
    const payload = { text: data.get('text') || '', done: data.has('done'), billable: data.has('billable') ? Number(data.get('billable')) : undefined, at: data.has('at') ? new Date(data.get('at')).getTime() : undefined };
    const o = state.orders.find((x) => x.id === id);
    if (!D.apply(o, kind, payload)) { toast('Проверьте поля и время начала'); return; }
    sheet.close(); draw(); toast(kind === 'finish' ? 'Работа завершена · в разделе «Выполнено»' : 'Сохранено в макете');
  });
  sheet.addEventListener('click', (event) => { if (event.target === sheet) sheet.close(); });
  setInterval(() => {
    const before = state.orders.filter((o) => o.state === 'scheduled').length;
    D.due(state.orders, Date.now());
    if (state.orders.filter((o) => o.state === 'scheduled').length !== before) draw();
    for (const node of document.querySelectorAll('[data-clock]')) {
      const o = state.orders.find((x) => x.id === node.dataset.clock);
      if (o) node.textContent = D.duration(D.elapsed(o, Date.now()));
    }
  }, 1000);
  draw();
})();
