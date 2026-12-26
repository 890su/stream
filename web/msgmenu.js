// What a message's menu does (actions.js), wired to the app: reply, edit, forward, copy, split into its own chat, link, archive,
// delete with «Отменить»; a part of a message — copied, forwarded or quoted (textselect.js); «☑+» — a task with this message, its
// interlocutor and their counterparty (msgtask.js). The centre and the details panel share these actions.
import { setupActions } from './actions.js';
import { setupTextSelect } from './textselect.js';
import { openQuickTask } from './msgtask.js';
import { makeTaskChange, makePersonChange, makeCounterpartyChange } from './shared.js';
import { conversationOf } from './conversations.js';
import { isWide } from './layout.js';

export function setupMessageMenu({ feed, composer, details, chatView, system, picker, bulk, correct, link, pickLink, forward, openNote, go, notify }) {
  const quickTask = (view) => {
    const conversation = feed.conversations().find((item) => item.views.some((each) => each.id === view.id)) ?? null;
    const queueEntry = (entry) => composer.queue(entry).catch((error) => { notify(error.message); throw error; });
    openQuickTask(view, { conversation, views: conversation?.views ?? [view], people: feed.people(), counterparties: feed.counterparties(),
      savePerson: (id, change) => queueEntry(makePersonChange(id, change)).catch(() => {}),
      saveCounterparty: (id, change) => queueEntry(makeCounterpartyChange(id, change)),
      create: async (change) => {
        const id = crypto.randomUUID();
        try { await composer.queue(makeTaskChange(id, change)); } catch (error) { notify(`Задача не создана. ${error.message}`); return false; }
        notify(`Задача «${change.title}» создана`, { label: 'Открыть', run: () => details.openTask(id) });
        return true;
      } });
  };
  const textSelect = setupTextSelect({
    getView: (id) => feed.view(id),
    onCopy: async (text) => { try { await navigator.clipboard.writeText(text); notify('Скопировано'); } catch { notify('Не удалось скопировать: браузер не дал доступ к буферу обмена'); } },
    onForward: (view, text) => forward([{ ...view, text, richText: null }]),
    onQuote: (view, text) => { if (details?.taskOpen()) details.replyIn(view); composer.reply(view, text); },
  });
  setupActions({
    list: document.body, // the centre and the details panel share the same message actions
    getView: (id) => feed.view(id),
    textSelect,
    onAction: async (op, view) => {
      if (op === 'reply') { if (details?.taskOpen()) details.replyIn(view); else composer.reply(view); } // in a task card the tile follows
      else if (op === 'task') details.createFrom(view);
      else if (op === 'split') {
        const back = view.split ? 'split' : 'unsplit';
        await correct(view, view.split ? 'unsplit' : 'split');
        notify(view.split ? 'Сообщение возвращено в чат' : 'Сообщение — отдельным чатом', { label: 'Отменить', run: () => correct(view, back) });
      }
      else if (op === 'chat-open') { const key = feed.keyOf(view.id) ?? conversationOf(view.event); if (key === 'me') go('notes'); else chatView.open(key); }
      else if (op === 'system') system.open();
      else if (op === 'retry') { if (view.delivery?.action) system.retry(view.delivery.action); }
      else if (op === 'edit') composer.edit(view);
      else if (op === 'history') details.openMessage(view.id);
      else if (op === 'continue') composer.proceed(view);
      else if (op === 'forward') forward([view]);
      else if (op === 'unlink-next') {
        const next = feed.nextLinked(view.id);
        if (!next) return;
        await correct(next, 'unlink');
        notify('Следующее сообщение отвязано', { label: 'Отменить', run: () => link(next, view.id) });
      } else if (op === 'link-from') pickLink(view);
      else if (op === 'quick-task') quickTask(view);
      else if (op === 'note-open') { if (isWide()) details.editNote(view.id); else openNote({ view }); } // a wide screen edits it in the panel
      else if (op === 'pick') picker.take(view);
      else if (op === 'select') bulk.enter(view);
      else if (op === 'toggle') bulk.toggle(view);
      else if (op === 'topic-open') details.openFor(view);
      else if (op === 'link') {
        if (view.continues) { await correct(view, 'unlink'); notify('Отделено от предыдущего', { label: 'Отменить', run: () => link(view, view.continues) }); return; }
        pickLink(view);
      }
      else if (op === 'copy') {
        try { await navigator.clipboard.writeText(view.text); notify('Текст скопирован'); }
        catch { notify('Не удалось скопировать: браузер не дал доступ к буферу обмена'); }
      } else if (op === 'archive') {
        const back = view.archived;
        await correct(view, back ? 'unarchive' : 'archive');
        notify(back ? 'Возвращено из архива' : 'В архиве', { label: back ? 'Отменить' : 'Вернуть', run: () => correct(view, back ? 'archive' : 'unarchive') });
      } else if (op === 'delete') {
        await correct(view, 'delete');
        notify('Сообщение удалено', { label: 'Отменить', run: () => correct(view, 'restore') });
      }
    },
  });
}
