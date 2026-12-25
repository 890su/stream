// «Настройки» of the tasks app (CONCEPT.md §2.16): the person's name, their devices and a code for another one, the app on the home
// screen, the download and the deletion of their data. Also what happens when the server no longer lets this device in.
import { getSetting, setSetting, forgetJournal, forgetQueue } from './db.js';
import { callApi, deviceCodeNode, installNodes, PRIVACY } from './join.js';
import { featuresBlock } from './appfeatures.js';

const element = (tag, className, text) => Object.assign(document.createElement(tag), { className: className ?? '', ...(text !== undefined ? { textContent: text } : {}) });
const button = (className, text, onClick) => { const node = element('button', className, text); node.type = 'button'; node.onclick = onClick; return node; };
const seen = (at) => new Date(at).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

async function download(notify) {
  notify('Собираю архив…');
  const response = await fetch('/api/me/export', { headers: { Authorization: `Bearer ${await getSetting('ownerToken')}` } });
  if (!response.ok) throw new Error('Архив не собрался. Повторите позже');
  const url = URL.createObjectURL(await response.blob());
  const link = Object.assign(document.createElement('a'), { href: url, download: 'Мои задачи.zip' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
async function forgetAll() { await forgetQueue(); await forgetJournal(); await setSetting('ownerToken', null); await setSetting('person', null); try { localStorage.clear(); } catch { /* private mode */ } }

function dataNodes(notify) {
  const say = (run) => () => run().catch((error) => notify(error instanceof TypeError ? 'Нет связи' : error.message));
  return [button('link-button', 'Скачать мои данные', say(() => download(notify))),
    button('link-button danger', 'Удалить мои данные', say(async () => {
      if (!confirm('Удалить все ваши задачи, заметки и файлы? Вернуть их будет нельзя. Из резервных копий сервера они исчезнут через 30 дней.')) return;
      await callApi('/api/me', 'DELETE', { confirm: true });
      await forgetAll();
      location.reload();
    }))];
}

// Fills the box in «Настройки»; drawn anew each time the settings open.
// `features()` — { off, queue } once the journal is read: «Возможности» (appfeatures.js).
export function setupAccount({ box, dialog, notify, features = () => null }) {
  async function draw() {
    let me;
    try { me = await callApi('/api/me'); } catch (error) { box.replaceChildren(element('p', 'hint', error.message)); return; }
    const name = Object.assign(document.createElement('input'), { type: 'text', value: me.name, maxLength: 80, id: 'account-name' });
    name.onkeydown = (event) => { if (event.key === 'Enter') { event.preventDefault(); name.blur(); } };
    name.onchange = async () => {
      try { const saved = await callApi('/api/me', 'PUT', { name: name.value }); name.value = saved.name; me.name = saved.name; notify('Имя сохранено'); }
      catch (error) { name.value = me.name; notify(error.message); }
    };
    const devices = me.devices.map((device) => {
      const row = element('div', 'system-row');
      row.append(element('span', '', device.title), element('span', 'state', device.current ? 'это устройство' : seen(device.seen_at)));
      if (!device.current) row.append(button('link-button', 'Отключить', async () => {
        try { await callApi(`/api/me/devices/${device.id}`, 'DELETE'); notify('Устройство отключено'); void draw(); } catch (error) { notify(error.message); }
      }));
      return row;
    });
    const label = Object.assign(element('label', '', 'Ваше имя'), { htmlFor: 'account-name' });
    const install = installNodes({ onDone: draw });
    const switches = features();
    box.replaceChildren(label, name, ...(switches ? [featuresBlock({ ...switches, notify })] : []), element('h4', 'account-title', 'Устройства'), ...devices, deviceCodeNode('Подключить устройство'),
      ...(install.length ? [element('h4', 'account-title', 'На главный экран'), ...install] : []),
      element('h4', 'account-title', 'Мои данные'), element('p', 'hint', PRIVACY), ...dataNodes(notify));
  }
  new MutationObserver(() => { if (dialog.open) void draw(); }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
}

// The server refused this device (`access-lost`, feedpage.js). A dropped device forgets the journal and goes back to the entrance;
// a closed access leaves the person their data. What was not sent stays on the device and goes when the access is back.
export function watchAccess({ notify }) {
  let busy = false;
  window.addEventListener('access-lost', async () => {
    if (busy) return;
    busy = true;
    try {
      const me = await callApi('/api/me');
      if (me.state !== 'closed') { busy = false; return; }
      await forgetJournal();
      const dialog = element('dialog', 'screen join');
      dialog.addEventListener('cancel', (event) => event.preventDefault());
      const body = element('div', 'sheet-body join-body');
      body.append(element('h2', '', 'Доступ закрыт'), element('p', '', 'Тот, кто вас пригласил, закрыл доступ к приложению. Ваши задачи сохранены: их можно скачать.'),
        ...dataNodes(notify), button('primary', 'Проверить снова', () => location.reload()));
      dialog.append(body);
      document.body.append(dialog);
      dialog.showModal();
    } catch (error) {
      busy = false;
      if (error.status !== 401) return; // no network: nothing is known yet
      await forgetJournal();
      await setSetting('ownerToken', null);
      location.reload();
    }
  });
}
