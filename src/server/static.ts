import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

// App shell files are served under /v/<build>/ so that no cache in between (browser, Cloudflare,
// service worker) can mix files from different versions. The build id is a hash of their content.
export const VERSIONED = ['dom.js', 'notify.js', 'msgmenu.js', 'magicwire.js', 'givewire.js', 'projectwire.js', 'launch.js', 'projecthead.js', 'projectapp.js', 'apppanel.js', 'notices.js', 'projectmembers.js', 'projectaccess.js', 'taskchat.js', 'roleswitch.js', 'appfeatures.js', 'clientplate.js', 'projectsettings.js', 'taskcut.js', 'boxstep.js', 'sidetabs.js', 'paneltrail.js', 'panelinput.js', 'theme.js', 'textdates.js', 'foundrow.js', 'cardfields.js', 'fieldsheet.js', 'taskmenu.js', 'cardpagewire.js', 'taskpage.css', 'boxrow.js', 'quickwrite.js', 'kinds.js', 'stagebar.js', 'kindsheet.js', 'wordrows.js', 'reports.js', 'reportsview.js', 'family.js', 'subtasks.js', 'kidsclose.js', 'app.js', 'features.js', 'join.js', 'account.js', 'peoplebox.js', 'people.css', 'sharefields.js', 'sharedstore.js', 'given.js', 'givesheet.js', 'sharedblock.js', 'push.js', 'repeats.js', 'repeatmove.js', 'reminders.js', 'editorrepeat.js', 'duehold.js', 'composer.js', 'composersend.js', 'composervoice.js', 'forward.js', 'forwardsheet.js', 'forward.css', 'richtext.js', 'linkify.js', 'richinput.js', 'expandededitor.js', 'composercontext.js', 'composeractions.js', 'aieditor.js', 'composer.css', 'draftfiles.js', 'voice.js', 'bubble.js', 'feed.js', 'feedrows.js', 'feedlists.js', 'feedmodel.js', 'feedpage.js', 'outbox.js', 'refreshnow.js', 'sync.js', 'db.js', 'shared.js', 'live.js', 'smscodes.js', 'projection.js', 'marks.js', 'actions.js', 'textselect.js', 'suggest.js', 'tagrow.js', 'versioncard.js', 'picker.js', 'select.js', 'drawer.js', 'panelsize.js', 'panelnav.js', 'chatdirectory.js', 'organizations.js', 'notepanel.js', 'convfilter.js', 'channels.js', 'channelsettings.js', 'convgroups.js', 'phonebubble.js', 'tgbubble.js', 'receipts.js', 'system.js', 'tggroups.js', 'viberscreen.js', 'appbadge.js', 'chatview.js', 'taskfold.js', 'filters.js', 'details.js', 'detailstask.js', 'detailspanel.js', 'detailsside.js', 'taskdetails.js', 'taskactions.js', 'tasklist.js', 'days.js', 'layout.js', 'bulk.js', 'settings.js', 'outbound.js', 'outsend.js', 'mailsubject.js', 'emailtargets.js', 'mailbox.js', 'recipients.js', 'motion.js', 'toasthost.js', 'donecard.js', 'question.js', 'proposals.js', 'questions.js', 'parties.js', 'conversations.js', 'queue.js', 'readchat.js', 'snooze.js', 'favourites.js', 'search.js', 'searchtext.js', 'searchbar.js', 'cardtalk.js', 'dayplan.js', 'planevents.js', 'eventsheet.js', 'dayload.js', 'dayreview.js', 'reviewwire.js', 'reviews.js', 'reviewparts.js', 'morningreview.js', 'weekreview.js', 'contextpanel.js', 'convcontext.js', 'googlebox.js', 'gtasksbox.js', 'keysbox.js', 'systemcards.js', 'convlist.js', 'convarchive.js', 'scrollpin.js', 'taskquick.js', 'swipe.js', 'convquick.js', 'tasklink.js', 'tasklinkmenu.js', 'chatlinks.js', 'tasklog.js', 'taskpanes.js', 'cardtabs.js', 'process.js', 'processpane.js', 'works.js', 'worksview.js', 'worksheet.js', 'worktypes.js', 'workswire.js', 'works.css', 'orderline.js', 'orderactions.js', 'executor.js', 'requestapp.js', 'requestapi.js', 'requestforms.js', 'requestui.js', 'requests.css', 'reportsheet.js', 'cancelsheet.js', 'reportwire.js', 'tilespread.js', 'chattasks.js', 'chattask.js', 'chatcard.js', 'donesheet.js', 'itemdrag.js', 'projects.js', 'projectview.js', 'projectpanel.js', 'taskview.js', 'listviews.js', 'listswitch.js', 'horizons.js', 'sidetask.js', 'boardcols.js', 'boardgroups.js', 'boardcard.js', 'boardhead.js', 'boardfilter.js', 'boardkeys.js', 'boardswipe.js', 'boardviewpanel.js', 'boardview.js', 'board.css', 'holdrender.js', 'viewswitch.js', 'linkwindow.js', 'linkstate.js', 'focus.js', 'pulse.js', 'backclose.js', 'contacts.js', 'contactlinks.js', 'contactprofile.js', 'contactsync.js', 'contactaccounts.js', 'person.css', 'personthreads.js', 'channelpicker.js', 'contactdialog.js', 'conversationkey.js', 'counterpartyline.js', 'personcard.js', 'emaillist.js', 'counterpartycard.js', 'taskbar.js', 'tasksheet.js', 'taskcard.js', 'participants.js', 'participantpicker.js', 'viewstate.js', 'viewstore.js', 'viewpanel.js', 'swipezones.js', 'peoplerow.js', 'peoplespread.js', 'taskpeople.js', 'taskjoin.js', 'plusmenu.js', 'plussheets.js', 'dashboard.js', 'contactspanel.js', 'contactacts.js', 'reachicons.js', 'queuehome.js', 'snoozetiles.js', 'topic.js', 'cardhead.js', 'magic.js', 'askline.js', 'recheck.js', 'taskdraft.js', 'tasktalk.js', 'cardpick.js', 'recipientsheet.js', 'archivesheet.js', 'aiwaiting.js', 'msgtask.js', 'boxes.js', 'boxevents.js', 'agendaview.js', 'calitems.js', 'callayout.js', 'calnav.js', 'calmode.js', 'calgesture.js', 'calparts.js', 'calday.js', 'calweek.js', 'calview.js', 'calwire.js', 'caldrag.js', 'calpress.js', 'calresize.js', 'calhours.js', 'whenpicker.js', 'taskorder.js', 'taskdrag.js', 'cardparts.js', 'chathead.js', 'bottomnav.js', 'tasktabs.js', 'icons.js', 'popmenu.js', 'taskadd.js', 'edges.js', 'contexts.js', 'goals.js', 'goalview.js', 'goalpanel.js', 'movesheet.js', 'toproject.js', 'taskedit.js', 'taskmoves.js', 'taskmovewire.js', 'listmenu.js', 'quickparse.js', 'boxmenu.js', 'minical.js', 'editorwhen.js', 'editorrows.js', 'taskeditor.js', 'taskpage.js', 'filterfields.js', 'grouping.js', 'userfilters.js', 'filtereditor.js', 'filterwire.js', 'notes.js', 'notemode.js', 'notesview.js', 'notewindow.js', 'notewire.js', 'styles.css', 'feed.css', 'panels.css', 'navigation.css', 'chat.css', 'screens.css', 'system.css', 'tasklist.css', 'editor.css', 'notes.css', 'calendar.css', 'wide.css'];
const ROOT_FILES = ['/manifest.json', '/icon-192.png', '/icon-512.png', '/fonts/golos-latin-wght-normal.woff2', '/fonts/golos-latin-ext-wght-normal.woff2', '/fonts/golos-cyrillic-wght-normal.woff2', '/fonts/LICENSE'];
const TEMPLATES = ['index.html', 'sw.js'];
const PLACEHOLDER = /__BUILD__/g;
const WEB = new URL('../../web/', import.meta.url);
const CONFIG = new URL('../../registry/capture.json', import.meta.url);
const COMPOSER_CONFIG = new URL('../../registry/composer.json', import.meta.url);

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/manifest+json', png: 'image/png', woff2: 'font/woff2',
};
const typeOf = (path: string) => TYPES[path.split('.').pop() ?? ''] ?? 'text/plain; charset=utf-8';
const read = (path: string) => readFile(new URL(path.replace(/^\//, ''), WEB));

// One page load asks for over two hundred files, and each request needs the id: it is counted once for a moment, not from all the
// files every time. In the container the files never change; a developer's edit shows a second later.
const ID_LASTS_MS = 1000;
let known: { at: number; id: Promise<string> } | undefined;
export function buildId(): Promise<string> {
  if (known && Date.now() - known.at < ID_LASTS_MS) return known.id;
  const id = countId();
  known = { at: Date.now(), id };
  id.catch(() => { known = undefined; });
  return id;
}
async function countId(): Promise<string> {
  const hash = createHash('sha256');
  for (const file of [...VERSIONED, ...TEMPLATES]) hash.update(file).update(await read(file));
  hash.update(await readFile(CONFIG));
  hash.update(await readFile(COMPOSER_CONFIG));
  return hash.digest('hex').slice(0, 12);
}

export interface StaticFile { body: Buffer | string; headers: Record<string, string> }

const fresh = { 'Cache-Control': 'no-cache' };
const forever = { 'Cache-Control': 'public, max-age=31536000, immutable' };

// `title` — another name of the same client: the tasks app (CONCEPT.md §2.16) in the page's title and on the home screen.
export async function staticFile(pathname: string, title?: string): Promise<StaticFile | null> {
  if (pathname === '/' || pathname === '/index.html' || pathname === '/sw.js') {
    const file = pathname === '/sw.js' ? 'sw.js' : 'index.html';
    const page = (await read(file)).toString('utf8').replace(PLACEHOLDER, await buildId());
    const body = title ? page.replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>`) : page;
    return { body, headers: { 'Content-Type': typeOf(file), ...fresh } };
  }
  const versioned = /^\/v\/([0-9a-f]{12})\/([a-z0-9-]+\.(?:js|css))$/.exec(pathname);
  if (versioned) {
    const [, build, file] = versioned;
    if (!VERSIONED.includes(file!) || build !== await buildId()) return null; // an old build is gone
    return { body: await read(file!), headers: { 'Content-Type': typeOf(file!), ...forever } };
  }
  if (title && pathname === '/manifest.json') {
    const manifest = { ...JSON.parse((await read(pathname)).toString('utf8')), name: title, short_name: title };
    return { body: JSON.stringify(manifest), headers: { 'Content-Type': typeOf(pathname), ...fresh } };
  }
  if (ROOT_FILES.includes(pathname)) return { body: await read(pathname), headers: { 'Content-Type': typeOf(pathname), ...fresh } };
  return null;
}
