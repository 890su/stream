// The server replaces __BUILD__ with the content hash of the app shell (src/server/static.ts).
import { saveEntry } from '/v/__BUILD__/db.js';
import { entryFromShare } from '/v/__BUILD__/shared.js';

const BUILD = '__BUILD__';
const CACHE = `stream-shell-${BUILD}`;
const VERSIONED = ['dom.js', 'notify.js', 'msgmenu.js', 'magicwire.js', 'givewire.js', 'projectwire.js', 'launch.js', 'projecthead.js', 'projectapp.js', 'apppanel.js', 'notices.js', 'projectmembers.js', 'projectaccess.js', 'taskchat.js', 'roleswitch.js', 'appfeatures.js', 'clientplate.js', 'projectsettings.js', 'taskcut.js', 'boxstep.js', 'sidetabs.js', 'paneltrail.js', 'panelinput.js', 'theme.js', 'textdates.js', 'foundrow.js', 'cardfields.js', 'fieldsheet.js', 'taskmenu.js', 'cardpagewire.js', 'taskpage.css', 'boxrow.js', 'quickwrite.js', 'kinds.js', 'stagebar.js', 'kindsheet.js', 'wordrows.js', 'reports.js', 'reportsview.js', 'family.js', 'subtasks.js', 'kidsclose.js', 'app.js', 'features.js', 'join.js', 'account.js', 'peoplebox.js', 'people.css', 'sharefields.js', 'sharedstore.js', 'given.js', 'givesheet.js', 'sharedblock.js', 'push.js', 'repeats.js', 'repeatmove.js', 'reminders.js', 'editorrepeat.js', 'duehold.js', 'composer.js', 'composersend.js', 'composervoice.js', 'forward.js', 'forwardsheet.js', 'forward.css', 'richtext.js', 'linkify.js', 'richinput.js', 'expandededitor.js', 'composercontext.js', 'composeractions.js', 'aieditor.js', 'composer.css', 'draftfiles.js', 'voice.js', 'bubble.js', 'feed.js', 'feedrows.js', 'feedlists.js', 'feedmodel.js', 'feedpage.js', 'outbox.js', 'refreshnow.js', 'sync.js', 'db.js', 'shared.js', 'live.js', 'smscodes.js', 'projection.js', 'marks.js', 'actions.js', 'textselect.js', 'suggest.js', 'tagrow.js', 'versioncard.js', 'picker.js', 'select.js', 'drawer.js', 'panelsize.js', 'panelnav.js', 'chatdirectory.js', 'organizations.js', 'notepanel.js', 'convfilter.js', 'channels.js', 'channelsettings.js', 'convgroups.js', 'phonebubble.js', 'tgbubble.js', 'receipts.js', 'system.js', 'tggroups.js', 'viberscreen.js', 'appbadge.js', 'chatview.js', 'taskfold.js', 'filters.js', 'details.js', 'detailstask.js', 'detailspanel.js', 'detailsside.js', 'taskdetails.js', 'taskactions.js', 'tasklist.js', 'days.js', 'layout.js', 'bulk.js', 'settings.js', 'outbound.js', 'outsend.js', 'mailsubject.js', 'emailtargets.js', 'mailbox.js', 'recipients.js', 'motion.js', 'toasthost.js', 'donecard.js', 'question.js', 'proposals.js', 'questions.js', 'parties.js', 'conversations.js', 'queue.js', 'readchat.js', 'snooze.js', 'favourites.js', 'search.js', 'searchtext.js', 'searchbar.js', 'cardtalk.js', 'dayplan.js', 'planevents.js', 'eventsheet.js', 'dayload.js', 'dayreview.js', 'reviewwire.js', 'reviews.js', 'reviewparts.js', 'morningreview.js', 'weekreview.js', 'contextpanel.js', 'convcontext.js', 'googlebox.js', 'gtasksbox.js', 'keysbox.js', 'systemcards.js', 'convlist.js', 'convarchive.js', 'scrollpin.js', 'taskquick.js', 'swipe.js', 'convquick.js', 'tasklink.js', 'tasklinkmenu.js', 'chatlinks.js', 'tasklog.js', 'taskpanes.js', 'cardtabs.js', 'process.js', 'processpane.js', 'works.js', 'worksview.js', 'worksheet.js', 'worktypes.js', 'workswire.js', 'works.css', 'orderline.js', 'orderactions.js', 'executor.js', 'requestapp.js', 'requestapi.js', 'requestforms.js', 'requestui.js', 'requests.css', 'reportsheet.js', 'cancelsheet.js', 'reportwire.js', 'tilespread.js', 'chattasks.js', 'chattask.js', 'chatcard.js', 'donesheet.js', 'itemdrag.js', 'projects.js', 'projectview.js', 'projectpanel.js', 'taskview.js', 'listviews.js', 'listswitch.js', 'horizons.js', 'sidetask.js', 'boardcols.js', 'boardgroups.js', 'boardcard.js', 'boardhead.js', 'boardfilter.js', 'boardkeys.js', 'boardswipe.js', 'boardviewpanel.js', 'boardview.js', 'board.css', 'holdrender.js', 'viewswitch.js', 'linkwindow.js', 'linkstate.js', 'focus.js', 'pulse.js', 'backclose.js', 'contacts.js', 'contactlinks.js', 'contactprofile.js', 'contactsync.js', 'contactaccounts.js', 'person.css', 'personthreads.js', 'channelpicker.js', 'contactdialog.js', 'conversationkey.js', 'counterpartyline.js', 'personcard.js', 'emaillist.js', 'counterpartycard.js', 'taskbar.js', 'tasksheet.js', 'taskcard.js', 'participants.js', 'participantpicker.js', 'viewstate.js', 'viewstore.js', 'viewpanel.js', 'swipezones.js', 'peoplerow.js', 'peoplespread.js', 'taskpeople.js', 'taskjoin.js', 'plusmenu.js', 'plussheets.js', 'dashboard.js', 'contactspanel.js', 'contactacts.js', 'reachicons.js', 'queuehome.js', 'snoozetiles.js', 'topic.js', 'cardhead.js', 'magic.js', 'askline.js', 'recheck.js', 'taskdraft.js', 'tasktalk.js', 'cardpick.js', 'recipientsheet.js', 'archivesheet.js', 'aiwaiting.js', 'msgtask.js', 'boxes.js', 'boxevents.js', 'agendaview.js', 'calitems.js', 'callayout.js', 'calnav.js', 'calmode.js', 'calgesture.js', 'calparts.js', 'calday.js', 'calweek.js', 'calview.js', 'calwire.js', 'caldrag.js', 'calpress.js', 'calresize.js', 'calhours.js', 'whenpicker.js', 'taskorder.js', 'taskdrag.js', 'cardparts.js', 'chathead.js', 'bottomnav.js', 'tasktabs.js', 'icons.js', 'popmenu.js', 'taskadd.js', 'edges.js', 'contexts.js', 'goals.js', 'goalview.js', 'goalpanel.js', 'movesheet.js', 'toproject.js', 'taskedit.js', 'taskmoves.js', 'taskmovewire.js', 'listmenu.js', 'quickparse.js', 'boxmenu.js', 'minical.js', 'editorwhen.js', 'editorrows.js', 'taskeditor.js', 'taskpage.js', 'filterfields.js', 'grouping.js', 'userfilters.js', 'filtereditor.js', 'filterwire.js', 'notes.js', 'notemode.js', 'notesview.js', 'notewindow.js', 'notewire.js', 'styles.css', 'feed.css', 'panels.css', 'navigation.css', 'chat.css', 'screens.css', 'system.css', 'tasklist.css', 'editor.css', 'notes.css', 'calendar.css', 'wide.css'];
const STATIC = ['/manifest.json', '/capture-config.json', '/icon-192.png', '/icon-512.png', '/fonts/golos-latin-wght-normal.woff2', '/fonts/golos-latin-ext-wght-normal.woff2', '/fonts/golos-cyrillic-wght-normal.woff2'];
const SHELL = ['/', ...STATIC, ...VERSIONED.map((file) => `/v/${BUILD}/${file}`)];
// The page and settings come from the network when it answers, so a new version shows on the next open.
const NETWORK_FIRST = new Set(['/', '/capture-config.json', '/manifest.json']);
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  // cache: 'reload' skips every HTTP cache on the way, including proxy and CDN browser TTLs.
  event.waitUntil(caches.open(CACHE)
    .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('stream-shell-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

async function networkFirst(url, key) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(new Request(url, { cache: 'no-store', signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS) }));
    if (response.ok) await cache.put(key, response.clone());
    return response;
  } catch {
    return (await cache.match(key)) ?? Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith((async () => {
      try {
        const entry = await entryFromShare(await request.formData());
        await saveEntry(entry);
        return Response.redirect(new URL('/?shared=1', self.location.origin), 303);
      } catch {
        return new Response('<!doctype html><html lang="ru"><meta charset="utf-8"><title>Stream</title><p>Не удалось сохранить данные на устройстве. Освободите место и повторите «Поделиться» из исходного приложения.</p><a href="/">Открыть Stream</a></html>', { status: 507, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
    })());
    return;
  }
  if (request.method !== 'GET' || url.pathname.startsWith('/api/') || url.pathname === '/healthz') return;
  const key = request.mode === 'navigate' && url.pathname === '/' ? '/' : url.pathname;
  if (!SHELL.includes(key)) return;
  if (NETWORK_FIRST.has(key)) { event.respondWith(networkFirst(url.href, key)); return; }
  // Versioned files never change under the same URL: the cache is always right.
  event.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(key)) ?? fetch(request)));
});

// Notifications (CONCEPT.md §2.16, push.js): the text comes ready from the server; a press opens the task or the chat
// (src/push/chatnotices.ts) in an open window or a new one. `badge` — chats not read yet, on the app's icon.
self.addEventListener('push', (event) => {
  let notice = {};
  try { notice = event.data?.json() ?? {}; } catch { /* a malformed message still has to be shown: browsers require it */ }
  if (Number.isInteger(notice.badge)) self.navigator.setAppBadge?.(notice.badge)?.catch?.(() => {});
  event.waitUntil(self.registration.showNotification(notice.title ?? 'Новое в задачах', { body: notice.body ?? '', tag: notice.tag, silent: notice.tag?.startsWith('executor-'), requireInteraction: notice.tag?.startsWith('executor-'), actions: notice.tag?.startsWith('executor-') ? [{ action: 'open', title: 'Открыть управление' }] : [], renotify: Boolean(notice.tag) && !notice.tag?.startsWith('executor-'), icon: '/icon-192.png', badge: '/icon-192.png', data: { task: notice.task ?? null, chat: notice.chat ?? null } }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { task, chat } = event.notification.data ?? {};
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!open) return self.clients.openWindow(task ? `/?task=${task}` : chat ? `/?chat=${encodeURIComponent(chat)}` : '/');
    open.postMessage({ task, chat });
    return open.focus();
  })());
});
