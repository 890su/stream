// Renders escaped fictional order cards, the global work controls and a simulated Android notification.
(() => {
  const D = globalThis.ExecutorDemo;
  const esc = (text = '') => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const btn = (label, action, id = '', cls = '') => `<button class="${cls}" data-action="${action}" data-id="${esc(id)}">${label}</button>`;
  const modeName = (order) => order.mode === 'field' ? 'Выезд' : 'Удалёнка';
  const time = (at) => new Date(at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const clock = (o) => o.mode === 'field' ? 'Время вручную' : `<span class="clock" data-clock="${esc(o.id)}">${D.duration(D.elapsed(o, Date.now()))}</span>`;
  function controls(o, compact = false) {
    return btn(o.working ? 'Ⅱ Пауза' : '▶ Продолжить', o.working ? 'pause' : 'resume', o.id, 'soft') +
      btn('✓ Завершить', 'finish', o.id, 'primary') +
      (!compact ? btn('+ Подзадача', 'subtask', o.id) + btn('⋯', 'more', o.id, 'more') : '');
  }
  function active(o, count) {
    if (!o) return '<div class="idle-strip"><span class="dot idle"></span>Нет активной работы<span>Примите заявку во «Входящих»</span></div>';
    return `<div class="work-strip ${o.working ? '' : 'paused'}">
      <div class="work-eyebrow"><span><i class="dot"></i>${o.working ? 'В работе' : 'На паузе'} · ${esc(D.projects[o.project])}</span><b>${clock(o)}</b></div>
      <div class="work-title">${btn(`${esc(o.id)} · ${esc(o.title)} <span>↗</span>`, 'open', o.id, 'title-button')}${count > 0 ? btn(`Ещё ${count} ▾`, 'active_list', '', 'count') : ''}</div>
      <div class="work-actions">${controls(o)}</div>
    </div>`;
  }
  function phone(o) {
    return `<div class="phone-head">На телефоне <span>предпросмотр Android</span></div>
      <div class="phone-frame"><div class="phone-status">12:40 <span>▰ ◔ ▮</span></div><div class="phone-date">Воскресенье, 27 декабря</div>
      ${o ? `<div class="notification"><div class="notice-eyebrow"><span class="notice-logo">890</span>Работа · сейчас</div>
        <div class="notice-title">${esc(o.id)} · ${o.working ? 'В работе' : 'На паузе'} <b>${clock(o)}</b></div>
        ${btn(esc(o.title), 'open', o.id, 'notice-open')}<p>${modeName(o)}${o.warranty ? ' · гарантия' : ''}</p>
        <div class="notice-actions">${btn(o.working ? 'Пауза' : 'Продолжить', o.working ? 'pause' : 'resume', o.id)}${btn('Завершить', 'finish', o.id)}${btn('+ Подзадача', 'subtask', o.id)}</div>
      </div>` : '<div class="notification"><p>Уведомление появится при начале работы</p></div>'}
      <div class="phone-lock">⌁</div></div><p class="phone-explain">Кнопки в макете работают.<br>Это изображение шторки, без запроса разрешений и отправки уведомлений на телефон.</p>`;
  }
  function card(o) {
    const meta = [o.id, modeName(o), o.company].filter(Boolean).map(esc).join(' · ');
    const status = o.state === 'scheduled' ? '▦ ' + time(o.scheduledAt) : o.state === 'waiting' ? o.waitingFor : o.state === 'cancelled' ? 'Отменена · ' + o.cancelReason : o.state === 'done' ? '✓ Выполнена · ' + time(o.closedAt) : o.working ? '● В работе' : o.paused ? 'Ⅱ На паузе' : '';
    let actions = '';
    if (o.state === 'inbox') actions = btn('Принять', 'accept', o.id, 'primary') + btn('Могу через', 'availability', o.id) + btn(o.declined ? 'Изменить отказ' : 'Не могу', 'decline', o.id, 'quiet');
    if (o.state === 'today') actions = controls(o, true);
    if (['scheduled', 'waiting'].includes(o.state)) actions = btn('В Сегодня', 'return_today', o.id) + (o.state === 'scheduled' ? btn('Перенести', 'schedule', o.id) : btn('Пример ответа клиента', 'client_reply', o.id, 'quiet'));
    if (o.state === 'done') actions = btn('Вернуть по гарантии', 'warranty', o.id);
    return `<article class="order ${o.urgent ? 'urgent' : ''}"><div class="order-meta">${meta}${o.urgent ? '<span class="urgent-label">Срочно</span>' : ''}</div>
      <h3>${btn(esc(o.title), 'open', o.id, 'title-button')}</h3>
      ${status ? `<div class="order-status ${o.working ? 'green' : ''}">${esc(status)}</div>` : `<div class="order-client">${esc(o.client)}</div>`}
      ${o.clientReplied ? '<div class="reply">Клиент ответил · таймер остановлен</div>' : ''}
      ${o.availability && o.state === 'inbox' ? `<div class="availability">${esc(o.availability)} · заявка свободна</div>` : ''}
      ${o.declined ? '<div class="availability">Вы не можете · заявка доступна другим</div>' : ''}
      ${o.items.length ? `<div class="progress">☑ ${o.items.filter((i) => i.done).length}/${o.items.length} подзадач</div>` : ''}
      <div class="card-actions">${actions}</div></article>`;
  }
  function details(o) {
    const tasks = o.items.map((item, index) => `<label class="check"><input type="checkbox" data-item="${index}" data-id="${esc(o.id)}" ${item.done ? 'checked' : ''} ${['done', 'cancelled'].includes(o.state) ? 'disabled' : ''}>${esc(item.text)}</label>`).join('');
    return `<div class="page-heading">${btn('← К списку', 'back', '', 'text-button')}<span>${esc(o.id)} · ${modeName(o)}</span></div>
      <h1 class="task-title">${esc(o.title)}</h1><p class="subtitle">${esc(o.company)} · ${esc(o.client)}</p>
      <div class="detail-block"><h2>Заявка</h2><p>${esc(o.description)}</p><div class="card-actions">${o.state === 'inbox' ? btn('Принять в работу', 'accept', o.id, 'primary') : ''}${['today', 'scheduled', 'waiting'].includes(o.state) ? btn('Записать работу', 'report', o.id) + btn('Все действия', 'more', o.id) : ''}</div></div>
      <div class="detail-block"><div class="block-heading"><h2>Подзадачи <span>${o.items.filter((i) => i.done).length}/${o.items.length}</span></h2>${['today', 'scheduled', 'waiting'].includes(o.state) ? btn('+ Добавить', 'subtask', o.id, 'text-button') : ''}</div>${tasks || '<p class="muted">Подзадач пока нет</p>'}</div>
      <div class="detail-block"><div class="block-heading"><h2>Ход работы</h2>${['today', 'scheduled', 'waiting'].includes(o.state) ? btn('+ Отчёт', 'report', o.id, 'text-button') : ''}</div>
      ${o.reports.map((r) => `<div class="record"><small>Вы · ${time(r.at)}</small><p>${esc(r.text)}</p></div>`).join('') || '<p class="muted">Запишите, что уже сделано</p>'}
      ${o.history.map((r) => `<div class="history">${time(r.at)} · ${esc(r.text)}</div>`).join('')}</div>`;
  }
  Object.assign(D, { esc, btn, modeName, time, controls, renderActive: active, renderPhone: phone, renderCard: card, renderDetails: details });
})();
