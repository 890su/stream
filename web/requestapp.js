// Runs the dedicated project tasks workspace while retaining existing authentication, journals and bot commands.
import { element, button } from './dom.js';
import { ensureEntered, installNodes } from './join.js';
import { getSetting, setSetting, listEntries, saveEntry, removeEntry, cacheEvents } from './db.js';
import { syncEntries } from './sync.js';
import { pushNodes } from './push.js';
import { makeTaskChange } from './shared.js';
import { requestApi, sendCommand, requestSection, requestTime, requestTiming } from './requestapi.js';
import { actionForm, captureForm, requestForm } from './requestforms.js';
import { REQUEST_SECTIONS, requestCard, requestDetail, requestActive } from './requestui.js';

export async function startRequestApp() {
  await ensureEntered();
  try { await requestApi('/api/me'); }
  catch (error) {
    if (error.status === 401) { await setSetting('ownerToken', null); await ensureEntered(); }
    else throw error;
  }
  document.body.classList.add('project-workspace');
  document.title = 'Заявки';
  const root = element('div', 'request-app');
  document.body.append(root);
  let data = { projects: [], tasks: [], incoming: [] }, projectId = await getSetting('rq-project'), section = 1, opened = null, chosen = null, search = '';
  let loading = false, busy = false, errorText = '', detailState = null, signature = '';
  const drafts = new Map();
  const status = element('div', 'rq-toast');
  status.setAttribute('role', 'status');
  let toastTimer;
  const toast = (text) => { status.textContent = text; status.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { status.hidden = true; }, 5000); };
  const project = () => data.projects.find((item) => item.id === projectId);
  const tasks = () => [...new Map([...data.incoming, ...data.tasks].map((task) => [task.id, task])).values()];
  const current = (id) => tasks().find((task) => task.id === id);
  const ctx = {
    open: async (id) => {
      opened = id; detailState = null;
      if (!drafts.has(id)) drafts.set(id, await getSetting('rq-report-' + id) || '');
      draw();
      try { detailState = await requestApi(`/api/tasks/${id}/actions`); }
      catch (error) { detailState = { actions: [], unavailable: error.message }; }
      if (opened === id) draw();
    },
    close: () => { opened = null; draw(); },
    choose: (id) => { chosen = id; draw(); },
    act: async (id, actionId) => {
      if (busy) return;
      try {
        const state = await requestApi(`/api/tasks/${id}/actions`);
        const action = state.actions.find((item) => item.id === actionId);
        if (!action) throw new Error(state.unavailable || 'Действие недоступно');
        const run = async (params) => {
          busy = true;
          try {
            await sendCommand(id, actionId, params);
            toast(({ accept: 'Заявка принята в работу', schedule: 'Работа запланирована', wait: 'Заявка перенесена в ожидание', finish: 'Заявка выполнена' })[actionId] || 'Сохранено');
            if (actionId === 'accept') { section = 1; opened = id; }
            if (['start', 'resume'].includes(actionId)) section = 1;
            if (actionId === 'schedule') section = 2;
            if (actionId === 'wait') section = 3;
            if (actionId === 'finish') section = 4;
            if (['schedule', 'wait', 'finish'].includes(actionId)) opened = null;
            await refresh(true);
          } finally { busy = false; }
        };
        if (Object.keys(action.params.properties || {}).length || ['release', 'nonurgent', 'need_field', 'warranty', 'decline'].includes(actionId)) actionForm(current(id), action, run);
        else await run({});
      } catch (error) { toast(error.message); await refresh(true); }
    },
    record: async (id, text, kind) => {
      try {
        await sendCommand(id, 'record', { text: text.trim(), kind });
        document.activeElement?.blur();
        drafts.delete(id); await setSetting(`rq-report-${id}`, null);
        await refresh(true); toast(kind === 'step' ? 'Подзадача добавлена' : 'Работа записана');
      } catch (error) { toast(error.message); throw error; }
    },
    step: async (id, item) => {
      try { await requestApi('/api/events', makeTaskChange(id, { op: 'update', items_set: [item] }).event); await refresh(true); }
      catch (error) { toast(error.message); await refresh(true); }
    },
    draft: (id) => drafts.get(id) || '',
    activeTasks: () => data.tasks,
    chosen: () => chosen,
    saveDraft: (id, value) => { drafts.set(id, value); void setSetting(`rq-report-${id}`, value); },
    attachment: async (file) => {
      try {
        const response = await fetch('/api/media/' + file.media_id, { headers: { Authorization: 'Bearer ' + await getSetting('ownerToken') } });
        if (!response.ok) throw new Error('Не удалось получить вложение');
        const url = URL.createObjectURL(await response.blob());
        const link = Object.assign(element('a'), { href: url, download: 'Вложение.' + (file.mime?.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'bin') });
        link.click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      } catch (error) { toast(error.message); }
    },
  };
  async function add(seed = '', shared = {}) {
    if (!project()) { toast('Сначала выберите доступный проект'); return; }
    await captureForm(project(), async () => { section = project()?.executor_mode || project()?.handler ? 0 : 1; await refresh(true); toast('Заявка добавлена'); }, seed, shared);
  }
  async function settings() {
    requestForm('Уведомления и устройство', (fields) => {
      void pushNodes({ notify: toast, redraw: () => {} }).then((nodes) => fields.append(...nodes));
      fields.append(...installNodes());
      return {};
    }, { title: 'Готово', run: async () => {} });
  }
  function draw() {
    const activeElement = document.activeElement;
    if (activeElement?.closest('.rq-record-form') || activeElement?.closest('.rq-step-form')) return;
    const scroll = root.querySelector('.rq-list')?.scrollTop || 0;
    root.replaceChildren();
    const side = element('aside', 'rq-sidebar');
    side.append(button('rq-icon rq-menu', '×', () => root.classList.remove('rq-menu-open'), 'Закрыть разделы'), element('div', 'rq-brand', 'Заявки'), button('rq-add', '+ Новая заявка', () => void add()));
    const nav = element('nav');
    nav.setAttribute('aria-label', 'Разделы заявок');
    REQUEST_SECTIONS.forEach((title, index) => {
      const count = tasks().filter((task) => task.project === projectId && requestSection(task) === index).length;
      const tab = button('rq-nav-item' + (section === index ? ' selected' : ''), '', () => { section = index; opened = null; root.classList.remove('rq-menu-open'); draw(); });
      tab.append(element('span', '', title));
      if (count) tab.append(element('small', '', String(count)));
      if (section === index) tab.setAttribute('aria-current', 'page');
      nav.append(tab);
    });
    side.append(nav, button('rq-settings', 'Уведомления и устройство', () => void settings()));
    const main = element('main', 'rq-main');
    const header = element('header', 'rq-header');
    header.append(button('rq-icon rq-menu', '☰', () => root.classList.toggle('rq-menu-open'), 'Открыть разделы'));
    const projectSelect = element('select', 'rq-project-select');
    projectSelect.setAttribute('aria-label', 'Проект');
    for (const item of data.projects) projectSelect.append(Object.assign(element('option', '', item.title), { value: item.id }));
    projectSelect.value = projectId || '';
    projectSelect.onchange = () => { projectId = projectSelect.value; opened = null; void setSetting('rq-project', projectId); draw(); };
    header.append(projectSelect, button('rq-icon', '↻', () => void refresh(true), 'Обновить заявки'));
    main.append(header);
    const active = requestActive(data.tasks, chosen, ctx);
    if (active) main.append(active);
    const heading = element('div', 'rq-list-heading');
    heading.append(element('h1', '', REQUEST_SECTIONS[section]));
    const find = Object.assign(element('input', 'rq-search'), { type: 'search', placeholder: 'Найти заявку', value: search });
    find.setAttribute('aria-label', 'Поиск заявок');
    find.oninput = () => { search = find.value; drawList(list); };
    heading.append(find);
    const list = element('div', 'rq-list');
    main.append(heading, list);
    root.append(side, main);
    if (opened) {
      const task = current(opened);
      const backdrop = button('rq-detail-backdrop', '', ctx.close, 'Закрыть заявку');
      root.append(backdrop);
      if (task) root.append(detailState ? requestDetail(task, detailState, ctx) : element('section', 'rq-detail rq-loading', 'Открываем заявку…'));
      else { opened = null; backdrop.remove(); }
    }
    const mobileAdd = button('rq-mobile-add', '+', () => void add(), 'Новая заявка');
    root.append(mobileAdd, status);
    drawList(list);
    list.scrollTop = scroll;
  }
  function drawList(list) {
    list.replaceChildren();
    if (errorText) {
      list.append(element('p', 'rq-error', errorText), button('rq-secondary', 'Повторить', () => void refresh(true)));
      return;
    }
    const items = tasks().filter((task) => task.project === projectId && requestSection(task) === section && [task.title, task.note, task.remote?.number].join(' ').toLowerCase().includes(search.toLowerCase()));
    for (const [field, title] of [[false, 'Удалённо'], [true, 'С выездом']]) {
      const group = items.filter((task) => Boolean(task.remote?.field) === field);
      if (!group.length) continue;
      list.append(element('h2', 'rq-group-title', title), ...group.map((task) => requestCard(task, ctx)));
    }
    if (!items.length) {
      const empty = element('div', 'rq-empty');
      empty.append(element('h2', '', search ? 'Ничего не найдено' : section === 1 ? 'На сегодня заявок нет' : 'Здесь пока нет заявок'));
      empty.append(element('p', '', !data.projects.length ? 'Владелец ещё не добавил вас в проект.' : section === 0 ? 'Добавьте заявку или дождитесь новой от клиента.' : section === 2 ? 'Назначьте дату в заявке — она появится здесь.' : section === 3 ? 'Здесь заявки, по которым ждём ответ клиента.' : section === 4 ? 'Завершённые заявки и отчёты будут здесь.' : 'Можно принять входящую или добавить свою.'));
      if (section === 1 && data.projects.length) empty.append(button('rq-primary', 'Посмотреть входящие', () => { section = 0; draw(); }));
      list.append(empty);
    }
  }
  async function refresh(force = false) {
    if (loading) return;
    loading = true;
    try {
      const next = await requestApi('/api/executor/workspace');
      next.projects = next.projects.filter((item) => item.status === 'active');
      const raw = JSON.stringify(next);
      const changed = signature !== raw;
      signature = raw; data = next; errorText = ''; delete root.dataset.stale;
      if (!project()) projectId = data.projects[0]?.id || null;
      if (opened) {
        if (!drafts.has(opened)) drafts.set(opened, await getSetting(`rq-report-${opened}`) || '');
        detailState = await requestApi(`/api/tasks/${opened}/actions`).catch((error) => ({ actions: [], unavailable: error.message }));
      }
      if (changed || force) draw();
    } catch (error) { errorText = error.message; root.dataset.stale = 'true'; if (!data.tasks.length || force) draw(); }
    finally { loading = false; }
  }
  const unsent = (await listEntries()).filter((entry) => entry.event.source !== 'share');
  if (unsent.length) await syncEntries({ list: async () => unsent, save: saveEntry, remove: removeEntry }, await getSetting('ownerToken'), fetch, (event) => cacheEvents([event]), 15000);
  await refresh(true);
  if ('serviceWorker' in navigator) {
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloading && !document.querySelector('.rq-dialog[open]')) { reloading = true; location.reload(); } });
    const registration = await navigator.serviceWorker.register('/sw.js', { type: 'module', updateViaCache: 'none' }).catch(() => null);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { void registration?.update(); void refresh(); } });
    navigator.serviceWorker.addEventListener('message', (event) => { void refresh(true).then(() => { if (event.data?.task) void ctx.open(event.data.task); }); });
  }
  setInterval(() => { if (!document.hidden && !busy) void refresh(); }, 12000);
  setInterval(() => {
    for (const clock of root.querySelectorAll('[data-request-clock]')) { const task = current(clock.dataset.requestClock); if (task) clock.textContent = requestTime(requestTiming(task)); }
  }, 1000);
  const params = new URL(location.href).searchParams;
  if (params.get('task')) void ctx.open(params.get('task'));
  const shared = (await listEntries()).filter((entry) => entry.event.source === 'share');
  if (params.has('shared') && shared.length && project()) {
    const entry = shared.at(-1);
    let text = [entry.event.payload.text, entry.event.payload.url].filter(Boolean).join('\n');
    for (const file of entry.files || []) if (/vcard|text/.test(file.blob.type)) text += '\n' + await file.blob.text();
    await add(text, { files: entry.files || [], sourceId: entry.event.id });
  }
  history.replaceState(history.state, '', location.pathname);
}
