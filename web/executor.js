// Renders the executor project sections and the global confirmed active-order controls.
import { element, button } from './dom.js';
import { getSetting } from './db.js';
import { orderActionBlock } from './orderactions.js';

const sections = ['Входящие', 'Сегодня', 'Запланировано', 'Ожидание', 'Выполнено'];
const selected = new Map();
export function executorSection(task, now = Date.now()) {
  if (['done', 'cancelled'].includes(task.remote?.status)) return 4;
  if (task.remote?.status === 'open') return 0;
  if (task.status === 'waiting') return 3;
  const start = task.start?.date;
  if (start && Date.parse(start + 'T' + (task.start.time || '00:00')) > now) return 2;
  return 1;
}
export function elapsed(remote, now = Date.now()) {
  return Math.max(0, remote.elapsed_ms || 0) + (remote.running_since ? Math.max(0, now - Date.parse(remote.running_since)) : 0);
}
export function clock(remote, now) {
  const seconds = Math.floor(elapsed(remote, now) / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map((n) => String(n).padStart(2, '0')).join(':');
}
async function request(path) {
  const response = await fetch(path, { cache: 'no-store', headers: { Authorization: `Bearer ${await getSetting('ownerToken')}` } });
  if (!response.ok) throw new Error('Не удалось обновить заявки');
  return response.json();
}
export function executorProject(project, tasks, open, notify) {
  const root = element('div', 'executor-project');
  const tabs = element('div', 'chips');
  tabs.setAttribute('role', 'navigation');
  tabs.setAttribute('aria-label', 'Разделы заявок');
  const content = element('div');
  const index = selected.get(project.id) ?? 1;
  sections.forEach((title, i) => {
    const tab = button('chip ' + (index === i ? 'on' : 'suggest'), title, () => {
      selected.set(project.id, i);
      root.replaceWith(executorProject(project, tasks, open, notify));
    });
    tab.setAttribute('aria-current', index === i ? 'page' : 'false');
    tabs.append(tab);
  });
  root.append(tabs, content);
  const draw = (items) => {
    content.replaceChildren();
    for (const [field, title] of [[false, 'Удалёнка'], [true, 'Выезд']]) {
      const group = items.filter((task) => Boolean(task.remote.field) === field);
      if (!group.length) continue;
      content.append(element('h3', 'picker-section', title));
      for (const task of group) {
        const card = element('div', 'project-member');
        card.append(button('link-button', `${task.remote.number} · ${task.title}`, () => {
          if (index === 0) card.append(orderActionBlock(task, notify));
          else open(task.id);
        }));
        if (index !== 0) card.append(element('p', 'details-meta', task.remote.status === 'paused' ? 'На паузе' : task.start?.date ?? ''));
        content.append(card);
      }
    }
    if (!items.length) content.append(element('p', 'details-meta', 'В этом разделе пока нет заявок'));
  };
  if (index === 0 && !project.handler && !project.order_queue) {
    content.textContent = 'Доступ к входящей очереди выдаёт владелец проекта.';
  } else if (index === 0) {
    content.textContent = 'Загружаем входящие…';
    void request(`/api/projects/${project.id}/order-queue`).then(({ orders }) => draw(orders)).catch((error) => { content.textContent = error.message; });
  } else draw(tasks.filter((task) => task.project === project.id && task.remote && executorSection(task) === index));
  return root;
}
export function startActiveOrders(open, notify) {
  const strip = element('aside', 'executor-active');
  strip.setAttribute('aria-label', 'Активная заявка');
  document.body.append(strip);
  let orders = [], chosen = null, busy = false, previous = '';
  async function refresh() {
    if (busy) return;
    busy = true;
    try {
      const result = await request('/api/executor/active');
      orders = result.orders;
      chosen = orders.some((task) => task.id === chosen) ? chosen : orders.at(-1)?.id;
      draw();
      const signature = JSON.stringify(orders);
      if (signature !== previous && 'Notification' in window && Notification.permission === 'granted') {
        previous = signature;
        const registration = await navigator.serviceWorker?.getRegistration();
        const task = orders.find((item) => item.id === chosen);
        if (task) await registration?.showNotification('Текущая работа', {
          body: task.remote.status === 'paused' ? 'На паузе · ' + clock(task.remote) : 'В работе · начато ' + new Date(task.remote.running_since || Date.now()).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' }),
          tag: 'executor-active', silent: true, requireInteraction: true,
          actions: [{ action: 'open', title: 'Открыть управление' }],
          data: { task: task.id },
        });
        else for (const item of await registration?.getNotifications({ tag: 'executor-active' }) ?? []) item.close();
      }
    } catch { if (orders.length) strip.dataset.stale = 'true'; }
    finally { busy = false; }
  }
  function draw() {
    strip.replaceChildren();
    strip.hidden = !orders.length;
    document.body.classList.toggle('has-executor-active', Boolean(orders.length));
    const task = orders.find((item) => item.id === chosen);
    if (!task) return;
    if (orders.length > 1) {
      const select = element('select');
      select.setAttribute('aria-label', 'Выбрать активную заявку');
      for (const item of orders) select.append(Object.assign(element('option', '', item.remote.number), { value: item.id }));
      select.value = chosen;
      select.onchange = () => { chosen = select.value; draw(); };
      strip.append(select);
    }
    strip.append(button('link-button', task.remote.number + ' · ' + task.title, () => open(task.id)));
    const timer = element('span', 'executor-clock', task.remote.field ? 'Выезд · время вручную' : clock(task.remote));
    timer.dataset.clock = 'true';
    strip.append(timer, element('span', 'details-meta', task.remote.status === 'paused' ? 'На паузе' : 'В работе'));
    strip.append(orderActionBlock(task, notify, refresh));
    delete strip.dataset.stale;
  }
  setInterval(() => {
    const task = orders.find((item) => item.id === chosen), timer = strip.querySelector('[data-clock]');
    if (task && timer && !task.remote.field) timer.textContent = clock(task.remote);
  }, 1000);
  setInterval(refresh, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
  window.addEventListener('queue-change', refresh);
  void refresh();
}
