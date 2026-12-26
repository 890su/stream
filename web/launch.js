// What the address asks for when the app opens, then the marks are dropped from it: back from Google's sign-in (googlebox.js),
// the share target (`shared`), the icon's shortcuts — voice, text, photo, «Новая задача», a box (manifest.json), and a notification
// pressed while the app was closed — a task or a chat (sw.js).
import { googleNotice } from './googlebox.js';
import { viewStore } from './viewstore.js';
import { BOXES } from './boxes.js';

const drop = (...names) => { const clean = new URL(location.href); for (const name of names) clean.searchParams.delete(name); history.replaceState(history.state, '', clean); };

export async function handleLaunch({ feed, composer, details, taskAdd, go, notify }) {
  const googleResult = googleNotice(location.search);
  if (googleResult) { notify(googleResult); drop('google', 'google_contacts'); }
  const params = new URL(location.href).searchParams;
  const mode = params.get('mode');
  if (params.has('shared')) feed.scrollToBottom();
  if (mode === 'voice') await composer.record();
  if (mode === 'text') composer.focus();
  const list = params.get('list');
  if (list && BOXES.some((box) => box.id === list)) { viewStore.replace({ when: 'all', whose: 'all', where: {}, box: list }); await go('tasks'); }
  if (params.get('add') === '1') { await go('tasks'); taskAdd.open(); }
  if (params.has('add') || params.has('list')) drop('add', 'list');
  const opened = params.get('task');
  if (opened) { if (feed.task(opened)) details.openTask(opened); drop('task'); }
  const chat = params.get('chat');
  if (chat) { drop('chat'); await go('conversations', chat); }
  if (mode === 'photo') { composer.openAttach(); notify('Выберите «Камера» или «Галерея»'); }
}
