// Models only the local prototype's order transitions and elapsed time; it never contacts a production service.
(() => {
  const demo = globalThis.ExecutorDemo ??= {};
  const owned = (order) => ['today', 'scheduled', 'waiting'].includes(order.state);
  const elapsed = (order, now) => order.elapsed + (order.runningSince === null ? 0 : Math.max(0, now - order.runningSince));
  function stop(order, now) {
    order.elapsed = elapsed(order, now); order.runningSince = null; order.working = false; order.paused = true;
  }
  function log(order, text, now) { order.history.push({ text, at: now }); }
  function apply(order, action, data = {}, now = Date.now()) {
    if (['accept', 'availability', 'decline'].includes(action) && order.state !== 'inbox') return false;
    if (['pause', 'resume', 'schedule', 'wait', 'release', 'field', 'cancel', 'finish', 'report', 'subtask'].includes(action) && !owned(order)) return false;
    switch (action) {
      case 'accept':
        order.state = 'today'; order.working = true; order.paused = false; order.declined = false;
        order.runningSince = order.mode === 'remote' ? now : null;
        log(order, 'Заявка принята' + (order.mode === 'remote' ? ', учёт времени запущен' : ', выездное время указывается вручную'), now); break;
      case 'availability': order.availability = `Могу: ${data.text}`; order.declined = false; break;
      case 'decline': order.declined = !order.declined; order.availability = ''; break;
      case 'pause':
        if (!order.working) return false;
        stop(order, now); log(order, 'Работа приостановлена', now); break;
      case 'resume':
        if (order.state !== 'today' || order.working) return false;
        order.working = true; order.paused = false; order.runningSince = order.mode === 'remote' ? now : null;
        log(order, 'Работа продолжена', now); break;
      case 'schedule':
        if (!Number.isFinite(data.at) || data.at <= now) return false;
        stop(order, now); order.state = 'scheduled'; order.scheduledAt = data.at;
        log(order, 'Запланировано на ' + new Date(data.at).toLocaleString('ru-RU'), now); break;
      case 'wait':
        if (!data.text?.trim()) return false;
        stop(order, now); order.state = 'waiting'; order.waitingFor = data.text.trim(); order.waitingAt = now; order.clientReplied = false;
        log(order, order.waitingFor, now); break;
      case 'client_reply':
        if (order.state !== 'waiting') return false;
        order.clientReplied = true; log(order, 'Клиент ответил: пример нового сообщения', now); break;
      case 'return_today':
        if (!['scheduled', 'waiting'].includes(order.state)) return false;
        order.state = 'today'; order.scheduledAt = null; order.clientReplied = false;
        log(order, 'Возвращено в Сегодня, таймер не запущен', now); break;
      case 'release':
        stop(order, now); order.state = 'inbox'; order.paused = false;
        log(order, 'Возвращено в общую очередь, прежние записи сохранены', now); break;
      case 'field':
        stop(order, now); order.mode = 'field'; order.working = true; order.paused = false;
        log(order, 'Необходим выезд; удалённый таймер остановлен', now); break;
      case 'report':
        if (!data.text?.trim()) return false;
        order.reports.push({ text: data.text.trim(), at: now }); break;
      case 'subtask':
        if (!data.text?.trim()) return false;
        order.items.push({ text: data.text.trim(), done: Boolean(data.done) }); break;
      case 'toggle_item':
        if (!owned(order) || !order.items[data.index]) return false;
        order.items[data.index].done = !order.items[data.index].done; break;
      case 'finish':
        if (!data.text?.trim() || (order.mode === 'field' && (!Number.isFinite(data.billable) || data.billable < 0))) return false;
        stop(order, now); order.state = 'done'; order.closedAt = now;
        order.reports.push({ text: data.text.trim(), at: now });
        if (order.mode === 'field') order.billable = data.billable;
        log(order, 'Работа выполнена', now); break;
      case 'cancel':
        if (!data.text?.trim()) return false;
        stop(order, now); order.state = 'cancelled'; order.closedAt = now; order.cancelReason = data.text.trim();
        log(order, 'Заявка отменена: ' + order.cancelReason, now); break;
      case 'warranty':
        if (order.state !== 'done') return false;
        order.warranty = true; order.state = 'today'; order.closedAt = null; order.working = true; order.paused = false;
        order.runningSince = order.mode === 'remote' ? now : null;
        log(order, 'Возвращено по гарантии. Оплата по умолчанию 0', now); break;
      default: return false;
    }
    return true;
  }
  function due(orders, now) {
    for (const order of orders) if (order.state === 'scheduled' && order.scheduledAt <= now) apply(order, 'return_today', {}, now);
  }
  const activeOrders = (orders) => orders.filter((order) => order.state === 'today' && order.working);
  const inSection = (order, section) => section === 'done' ? ['done', 'cancelled'].includes(order.state) : order.state === section;
  const duration = (ms) => {
    const sec = Math.max(0, Math.floor(ms / 1000));
    return [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map((n) => String(n).padStart(2, '0')).join(':');
  };
  Object.assign(demo, { apply, due, elapsed, activeOrders, inSection, duration });
})();
