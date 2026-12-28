// Builds focused capture, scheduling, waiting and closing forms for the project workspace.
import { element, button } from './dom.js';
import { getSetting, setSetting, removeEntry } from './db.js';
import { makeEntry, nameUuid } from './shared.js';
import { requestApi } from './requestapi.js';

export function requestForm(title, build, submit) {
  const dialog = element('dialog', 'rq-dialog');
  const form = element('form', 'rq-form');
  const header = element('header', 'rq-dialog-head');
  header.append(element('h2', '', title), button('rq-icon', '×', () => dialog.close(), 'Закрыть'));
  const fields = element('div', 'rq-form-fields');
  const inputs = build(fields);
  const message = element('p', 'rq-error');
  message.setAttribute('role', 'alert');
  const save = Object.assign(element('button', 'rq-primary', submit.title || 'Сохранить'), { type: 'submit' });
  const foot = element('footer', 'rq-form-foot');
  foot.append(button('rq-secondary', 'Отмена', () => dialog.close()), save);
  form.append(header, fields, message, foot);
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    save.disabled = true;
    message.textContent = '';
    try { await submit.run(inputs); dialog.close(); }
    catch (error) { message.textContent = error.message; }
    finally { save.disabled = false; }
  };
  dialog.append(form);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
export function requestField(parent, title, { tag = 'input', ...props } = {}) {
  const label = element('label', 'rq-field');
  const input = Object.assign(element(tag), props);
  label.append(element('span', '', title), input);
  parent.append(label);
  return input;
}
export function actionForm(task, action, run) {
  const title = { finish: 'Завершить заявку', cancel: 'Отменить заявку', schedule: 'Запланировать работу', wait: 'Жду клиента', availability: 'Когда сможете?' }[action.id] || action.title;
  return requestForm(title, (fields) => {
    fields.append(element('p', 'rq-form-context', task.title));
    const controls = {};
    for (const [key, spec] of Object.entries(action.params.properties || {})) {
      const label = { result: 'Что сделано', reason: action.id === 'wait' ? 'Что ждём от клиента' : 'Причина', until: 'Дата и время', billable_min: 'К оплате, минут', code: 'Смогу приступить' }[key] || key;
      const input = requestField(fields, label, { tag: spec.enum ? 'select' : spec.type === 'integer' || key === 'until' ? 'input' : 'textarea',
        ...(spec.type === 'integer' ? { type: 'number', min: spec.minimum ?? 0, max: spec.maximum, step: 1 } : {}),
        ...(key === 'until' ? { type: 'datetime-local' } : {}),
        required: action.params.required.includes(key), ...(spec.maxLength ? { maxLength: spec.maxLength } : {}) });
      if (spec.enum) for (const value of spec.enum) input.append(Object.assign(element('option', '', ({ '5m': 'Через 5 минут', '10m': 'Через 10 минут', '15m': 'Через 15 минут', '30m': 'Через полчаса', '1h': 'Через час', '3h': 'Через 3 часа', lunch: 'После обеда', eve: 'Вечером', tmr: 'Завтра' })[value] || value), { value }));
      if (key === 'result') input.value = task.report?.note || (task.works || []).map((work) => work.text).filter(Boolean).join('\n').slice(0, 3000);
      controls[key] = input;
    }
    if (!Object.keys(controls).length) fields.append(element('p', '', 'Подтвердите действие для этой заявки.'));
    return controls;
  }, { title: action.title, run: (controls) => run(Object.fromEntries(Object.entries(controls).flatMap(([key, input]) => !input.value.trim() ? [] : [[key, key === 'until' ? new Date(input.value).toISOString() : key === 'billable_min' ? Number(input.value) : input.value.trim()]]))) });
}
export async function captureForm(project, refresh, seed = '', shared = {}) {
  const key = `request-draft-${project.id}`;
  const draft = await getSetting(key) || { id: crypto.randomUUID(), title: '', text: seed, phone: '', contact: '', company: '', field: false, urgent: false };
  draft.at ||= new Date().toISOString();
  if (seed) draft.text = seed;
  if (!draft.phone) draft.phone = draft.text.match(/\+\d[\d ()-]{7,20}\d/)?.[0] || '';
  if (!draft.contact) draft.contact = draft.text.match(/(?:^|\n)FN[^:]*:(.+)/i)?.[1]?.trim() || '';
  if (!draft.company) draft.company = draft.text.match(/(?:^|\n)ORG[^:]*:(.+)/i)?.[1]?.trim() || '';
  return requestForm('Новая заявка', (fields) => {
    fields.append(element('p', 'rq-form-context', project.title));
    const text = requestField(fields, 'Сообщение или описание', { tag: 'textarea', rows: 5, maxLength: 700, value: draft.text, placeholder: 'Вставьте сообщение клиента или напишите задачу' });
    const title = requestField(fields, 'Что нужно сделать', { required: true, maxLength: 120, value: draft.title, placeholder: 'Например, настроить доступ к почте' });
    const phone = requestField(fields, 'Телефон', { type: 'tel', value: draft.phone, maxLength: 40 });
    const contact = requestField(fields, 'Контакт', { value: draft.contact, maxLength: 80 });
    const company = requestField(fields, 'Организация', { value: draft.company, maxLength: 80 });
    const mode = requestField(fields, 'Как выполнить', { tag: 'select' });
    for (const [value, label] of [['remote', 'Удалённо'], ['field', 'С выездом']]) mode.append(Object.assign(element('option', '', label), { value }));
    mode.value = draft.field ? 'field' : 'remote';
    const urgent = requestField(fields, 'Срочная', { type: 'checkbox', checked: draft.urgent });
    const files = requestField(fields, 'Файлы и фотографии', { type: 'file', multiple: true });
    if (shared.files?.length) fields.append(element('p', 'rq-form-context', 'Вложений из сообщения: ' + shared.files.length));
    const save = () => { void setSetting(key, { id: draft.id, at: draft.at, text: text.value, title: title.value, phone: phone.value, contact: contact.value, company: company.value, field: mode.value === 'field', urgent: urgent.checked }); };
    text.addEventListener('input', () => {
      if (!title.value) title.value = text.value.split('\n').find((line) => line.trim())?.slice(0, 120) || '';
      if (!phone.value) phone.value = text.value.match(/\+\d[\d ()-]{7,20}\d/)?.[0] || '';
      save();
    });
    for (const input of [title, phone, contact, company, mode, urgent]) input.addEventListener('input', save);
    return { text, title, phone, contact, company, mode, urgent, files };
  }, { title: 'Добавить заявку', run: async (inputs) => {
    const text = [inputs.text.value.trim(), inputs.contact.value.trim() && `Контакт: ${inputs.contact.value.trim()}`, inputs.phone.value.trim() && `Телефон: ${inputs.phone.value.trim()}`, inputs.company.value.trim() && `Организация: ${inputs.company.value.trim()}`].filter(Boolean).join('\n');
    if (text.length > 1000) throw new Error('Сократите описание до 1000 символов');
    await requestApi('/api/executor/capture', { id: draft.id, project: project.id, title: inputs.title.value.trim(), text, field: inputs.mode.value === 'field', urgent: inputs.urgent.checked });
    const files = [...(shared.files || []).map((file) => file.blob), ...inputs.files.files];
    if (files.length) {
      const entry = await makeEntry({ kind: 'file', files });
      entry.event.id = nameUuid('capture-files|' + draft.id + '|' + entry.files.map((file) => file.id).join('|'));
      entry.event.ts = draft.at;
      entry.event.payload.data = { comment: { task: draft.id, shared: true } };
      const token = await getSetting('ownerToken');
      for (const file of entry.files) {
        const response = await fetch('/api/media/' + file.id, { method: 'PUT', headers: { Authorization: 'Bearer ' + token, 'Content-Type': file.blob.type || 'application/octet-stream' }, body: file.blob });
        if (!response.ok) throw new Error('Заявка создана. Не удалось загрузить файл, повторите отправку.');
      }
      await requestApi('/api/events', entry.event);
    }
    if (shared.sourceId) await removeEntry(shared.sourceId);
    await setSetting(key, null);
    await refresh();
  } });
}
