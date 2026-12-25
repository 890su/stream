// Renders message bubbles, validated rich documents, media and delivery state.
import { partyName, partyOf } from './parties.js';
import { renderDocument } from './richtext.js';
import { linkify } from './linkify.js';
import { formatDuration } from './voice.js';
import { questionBlock } from './question.js';
import { play } from './motion.js';
import { snippet } from './projection.js';
import { isNote, reminderOf } from './notes.js';
import { icon } from './icons.js';
import { phoneBlock, isPhoneEvent } from './phonebubble.js';
import { messengerBlock, deliveryLine, deliveryText, isMessenger } from './tgbubble.js';
import { tickOf } from './receipts.js';

// Static, trusted icon markup. User content is only ever set through textContent.
const ICONS = {
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor"/><path d="M12 7.5V12l3 2"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  double: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m2 12.5 4.5 4.5L16 7.5M10.5 15.5 12 17l9.5-9.5"/></svg>',
  alert: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor"/><path d="M12 7.5v5.5M12 16.5v.2"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>',
  history: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5"/><path d="M4 4.5v4h4M12 8v4.5l3 1.8"/></svg>',
  unlink: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-.5.5"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l.5-.5"/><path d="M4 4l16 16"/></svg>',
  link: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  continue: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4v8a4 4 0 0 0 4 4h9"/><path d="m15 12 4 4-4 4"/></svg>',
  more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></svg>',
  task: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="11" height="11" rx="2" fill="none" stroke="currentColor"/><path d="m6.8 9.6 2 2 3.4-3.6"/><path d="M18 13.5v7M14.5 17h7"/></svg>',
  file: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"/><path d="M14 3v5h5"/></svg>',
};
const clock = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });
const remindAt = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
let playing; // the one audio element playing right now

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function sizeLabel(bytes) {
  if (!bytes) return '';
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} КБ` : `${(bytes / 1024 / 1024).toFixed(1)} МБ`;
}

export function bubbleSignature(view, queued, chain) {
  const reply = view.replyTo && [view.replyTo.id, snippet(view.replyTo)];
  return JSON.stringify([view.event.payload.media, view.event.ts, view.text, view.richText, view.tags, view.edited, view.archived, view.pending, view.replies, reply, view.delivery, view.receipt, view.remoteDeleted, view.taskIds, view.question, view.remind, reminderOf(view),
    chain && [chain.index, chain.ids.length, chain.title],
    queued ? queued.error || 'queued' : 'accepted']);
}

// «Заметка» over a note's text, with its reminder (CONCEPT.md §2.13): the colour is not the only sign.
function noteHead(view) {
  const head = element('div', 'note-head');
  const name = element('span');
  name.append(icon('note'), 'Заметка');
  head.append(name);
  const reminder = reminderOf(view);
  if (reminder) {
    const mark = element('span', `note-remind ${reminder}`);
    mark.append(icon('bell'), `${reminder === 'fired' ? 'напоминание' : 'напомнить'} ${remindAt.format(new Date(view.remind.until))}`);
    head.append(mark);
  }
  return head;
}

function meta(view, queued, extraClass = '', hasHistory = false) {
  const event = view.event;
  const box = element('span', `meta ${extraClass}`.trim());
  if (view.archived) box.append(element('span', 'meta-note', 'в архиве'));
  if (view.remoteDeleted) box.append(element('span', 'meta-note', 'удалено в Telegram'));
  // A small link instead of the word "edited": opens the message's details (details.js).
  if (hasHistory) {
    const link = element('button', 'history-link');
    link.type = 'button';
    link.innerHTML = ICONS.history;
    link.setAttribute('aria-label', view.edited ? 'Изменено. Подробности и версии' : 'Подробности сообщения');
    link.dataset.history = '';
    box.append(link);
  }
  const time = element('time', '', clock.format(new Date(event.ts)));
  time.dateTime = event.ts;
  // Sent, delivered, read — on this one mark (receipts.js tickOf); the words in its hint.
  const tick = tickOf(view, { queued, sent: view.delivery ? deliveryText(view.delivery) : '' });
  const status = element('span', `tick ${tick.cls}`.trim());
  status.innerHTML = ICONS[tick.icon];
  status.setAttribute('role', 'img');
  status.setAttribute('aria-label', tick.label);
  status.title = tick.label;
  if (tick.cls === 'tick-failed') box.classList.add('error');
  box.append(time, status);
  return box;
}

function voice(reference, load, notify) {
  const box = element('div', 'voice');
  const button = element('button', 'play');
  button.type = 'button';
  button.innerHTML = ICONS.play;
  button.setAttribute('aria-label', 'Слушать голосовое');
  const wave = element('div', 'wave');
  const track = element('div', 'track');
  const bar = element('span');
  track.append(bar);
  const duration = element('span', 'duration', formatDuration(reference.duration_s ?? 0));
  wave.append(track, duration);
  let audio;
  const show = (isPlaying) => {
    button.innerHTML = isPlaying ? ICONS.pause : ICONS.play;
    button.setAttribute('aria-label', isPlaying ? 'Пауза' : 'Слушать голосовое');
  };
  button.onclick = async () => {
    try {
      if (!audio) {
        button.disabled = true;
        audio = new Audio(await load(reference));
        audio.ontimeupdate = () => {
          const total = Number.isFinite(audio.duration) ? audio.duration : reference.duration_s || 1;
          bar.style.width = `${Math.min(100, (audio.currentTime / total) * 100)}%`;
          duration.textContent = formatDuration(audio.currentTime);
        };
        audio.onended = () => { show(false); bar.style.width = '0'; duration.textContent = formatDuration(reference.duration_s ?? 0); };
        audio.onpause = () => show(false);
        audio.onplay = () => show(true);
      }
      if (audio.paused) {
        if (playing && playing !== audio) playing.pause();
        playing = audio;
        await audio.play();
      } else audio.pause();
    } catch (error) { notify(error.message); }
    finally { button.disabled = false; }
  };
  box.append(button, wave);
  return box;
}

function gallery(photos, load, notify, view) {
  const box = element('div', `gallery count-${Math.min(photos.length, 4)}`);
  for (const reference of photos) box.append(photo(reference, load, notify, view));
  return box;
}

function photo(reference, load, notify, view) {
  const image = element('img', 'photo');
  image.alt = 'Фото';
  image.decoding = 'async';
  load(reference).then((url) => { image.src = url; }).catch((error) => { image.alt = 'Фото недоступно'; notify(error.message); });
  image.dataset.viewer = ''; // a tap opens the full-size viewer (app.js)
  // A single portrait photo gets a taller, narrower frame (styles.css).
  image.addEventListener('load', () => { if (image.naturalHeight > image.naturalWidth * 1.1) image.parentElement?.classList.add('portrait'); }, { once: true });
  image.alt = view?.text ? `Фото: ${snippet(view)}` : 'Фото';
  return image;
}

function file(reference, load, notify) {
  const button = element('button', 'file');
  button.type = 'button';
  const round = element('span', 'round');
  round.innerHTML = ICONS.file;
  const label = element('span');
  const kind = reference.mime === 'application/pdf' ? 'PDF' : { audio: 'Аудио', video: 'Видео' }[reference.mime.split('/')[0]] ?? 'Файл';
  label.append(element('div', 'file-name', kind), element('div', 'file-size', sizeLabel(reference.size_bytes)));
  button.append(round, label);
  button.onclick = async () => {
    try {
      const link = element('a');
      link.href = await load(reference);
      link.download = reference.media_id;
      link.click();
    } catch (error) { notify(error.message); }
  };
  return button;
}

// Long texts fold under a cut; the limits are data in registry/capture.json.
function textBlock(text, limits) {
  const block = element('div', 'text');
  block.append(linkify(text));
  const long = text.length > limits.collapse_chars || text.split(/\r?\n/).length > limits.collapse_lines;
  if (!long) return block;
  block.classList.add('clamped');
  const wrap = element('div', 'cut');
  const toggle = element('button', 'cut-toggle', 'Показать полностью');
  toggle.type = 'button';
  toggle.onclick = (event) => {
    event.stopPropagation();
    // The text grows or shrinks to its new height instead of jumping.
    const from = block.offsetHeight;
    const open = block.classList.toggle('clamped') === false;
    toggle.textContent = open ? 'Свернуть' : 'Показать полностью';
    play(block, [{ height: `${from}px`, overflow: 'hidden' }, { height: `${block.offsetHeight}px`, overflow: 'hidden' }]);
  };
  wrap.append(block, toggle);
  return wrap;
}

// The topic line. First message: title · N following ›. Later ones: ‹ N above · title · N below ›
// (no › on the last). Arrows jump to the neighbouring message of the topic; the title opens the topic screen.
function topicLine(chain, jump) {
  const line = element('div', 'topic-line');
  const above = chain.index;
  const below = chain.ids.length - 1 - chain.index;
  const arrow = (step, label, glyph) => {
    const button = element('button', 'topic-arrow', glyph);
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.onclick = (event) => { event.stopPropagation(); jump(chain.ids[chain.index + step]); };
    return button;
  };
  const title = element('button', `topic-title${chain.named ? ' named' : ''}`, chain.title);
  title.type = 'button';
  title.dataset.topicOpen = '';
  title.setAttribute('aria-label', `Тема «${chain.title}», сообщений: ${chain.ids.length}. Открыть тему`);
  const count = (value, label) => { const node = element('span', 'topic-count', String(value)); node.setAttribute('aria-label', label); return node; };
  if (above) line.append(arrow(-1, 'Предыдущее сообщение темы', '‹'), count(above, `Выше в теме: ${above}`));
  line.append(title);
  if (below) line.append(count(below, `Ниже в теме: ${below}`), arrow(1, 'Следующее сообщение темы', '›'));
  return line;
}

export function createBubble(view, queued, { load, notify, jump, chain, limits, next, faded, notebook = false, taskLine = null }) {
  const event = view.event;
  const payload = event.payload ?? {};
  const media = payload.media ?? [];
  const photos = media.filter((item) => item.mime.startsWith('image/'));
  if (notebook) {
    const preview = element('div', 'note-preview');
    appendContent(preview, view, { load, notify, media, photos, limits, notebook });
    if (view.question) preview.append(questionBlock(view));
    if (queued) preview.append(element('div', queued.error ? 'error-text' : 'note-pending', queued.error || 'На устройстве'));
    return preview;
  }
  const bubble = element('div', 'bubble');
  bubble.dataset.id = event.id;
  bubble.tabIndex = 0;
  bubble.setAttribute('aria-label', `Сообщение: ${snippet(view)}. Действия — долгое нажатие или клавиша меню`);
  bubble.classList.toggle('has-photo', photos.length > 0);
  bubble.classList.toggle('has-text', Boolean(view.text || payload.url));
  bubble.classList.toggle('has-tags', view.tags.length > 0);
  bubble.classList.toggle('archived', Boolean(faded ?? view.archived));
  // Someone else's SMS sits on the left, like a chat partner's message (CONCEPT.md §8.1).
  bubble.classList.toggle('incoming', (event.kind === 'sms' && payload.data?.sms?.direction === 'in')
    || (Boolean(payload.data?.telegram || payload.data?.viber || payload.data?.whatsapp || payload.data?.email || payload.data?.comment) && event.author !== 'me'));
  // State changes of sources and connectors (System screen) are notes, not messages; a tap opens the screen.
  bubble.classList.toggle('system', event.kind === 'system');
  if (event.kind === 'system') bubble.dataset.systemOpen = '';
  const note = isNote(view);
  bubble.classList.toggle('note', note);

  // Mouse users: a "more" button next to the bubble; touch users long-press (actions.js).
  const more = element('button', 'more');
  more.type = 'button';
  more.innerHTML = ICONS.more;
  more.setAttribute('aria-label', 'Действия с сообщением');
  more.dataset.actions = '';
  bubble.append(more);

  if (note) bubble.append(noteHead(view));
  // A shared comment (CONCEPT.md §2.16) says whose it is; my own is marked apart from the notes only I see.
  if (payload.data?.comment) bubble.append(element('div', 'comment-head', event.author === 'me' ? 'Видно участникам' : partyName(partyOf(event.author))));
  // In a conversation with a person of the tasks app: the task the comment is of (project app stage 3), a tap opens it.
  if (taskLine) {
    const line = element('button', 'comment-task', taskLine.text);
    line.type = 'button';
    line.setAttribute('aria-label', `Открыть задачу: ${taskLine.text}`);
    line.onclick = (clickEvent) => { clickEvent.stopPropagation(); taskLine.open(); };
    bubble.append(line);
  }
  if (payload.data?.outbound && payload.ref?.type === 'event') {
    const origin = element('button', 'link-button forward-origin', 'Пересланное сообщение'); origin.type = 'button';
    origin.onclick = (event) => { event.stopPropagation(); jump(payload.ref.id); }; bubble.append(origin);
  }
  if (chain) bubble.append(topicLine(chain, jump));
  if (view.replyTo) {
    const quote = element('button', 'quote');
    quote.type = 'button';
    quote.append(element('span', 'quote-title', 'Ответ на'), element('span', 'quote-text', snippet(view.replyTo)));
    quote.onclick = (clickEvent) => { clickEvent.stopPropagation(); if (!view.replyTo.deleted) jump(view.replyTo.id); };
    bubble.append(quote);
  }
  if (isPhoneEvent(event)) bubble.append(phoneBlock(view));
  if (isMessenger(event)) bubble.append(messengerBlock(view));
  appendContent(bubble, view, { load, notify, media, photos, limits });
  if (taskLine?.rows) bubble.append(element('div', 'comment-rows', taskLine.rows)); // a record «в отчёт»: its lines in «Ход работы»
  const onlyPhoto = photos.length && !view.text && !payload.url && !view.tags.length && !view.replyTo && !chain;
  // Under the message only what needs the owner (not sent, waits, a countdown, a scheduled time); sent / delivered / read — the mark.
  if (view.delivery && view.delivery.status !== 'done') bubble.append(deliveryLine(view));
  if (view.question) bubble.append(questionBlock(view));
  if (next) bubble.dataset.next = next;
  bubble.append(meta(view, queued, onlyPhoto ? 'photo-meta' : '', Boolean(view.edited || view.replyTo || view.replies || chain)));
  if (queued?.error) bubble.append(element('div', 'error-text', queued.error));
  return bubble;
}

// Reuse media controls and rich content without adding chat metadata to the notebook.
function appendContent(bubble, view, { load, notify, media, photos, limits, notebook }) {
  const event = view.event;
  const payload = event.payload;
  if (photos.length) bubble.append(gallery(photos, load, notify, view));
  for (const reference of media) {
    if (reference.mime.startsWith('image/')) continue;
    bubble.append(event.kind === 'voice' || reference.mime.startsWith('audio/') ? voice(reference, load, notify) : file(reference, load, notify));
  }
  if (!notebook && view.tags.length) bubble.append(element('div', 'tags', view.tags.join(' ')));
  if (view.text) {
    const rich = view.richText ?? (!view.edited ? payload.data?.rich_text : null);
    if (rich) {
      const content = renderDocument(rich, undefined, { links: true });
      content.className = 'rich-document';
      bubble.append(content);
    } else if (notebook) {
      const [first, ...rest] = view.text.trim().split(/\r?\n/);
      bubble.append(element('div', 'note-title', first));
      if (rest.length) { const copy = element('div', 'note-copy'); copy.append(linkify(rest.join('\n').trim())); bubble.append(copy); }
    } else bubble.append(textBlock(view.text, limits));
  }
  if (payload.url) {
    try {
      const parsed = new URL(payload.url);
      if (['http:', 'https:'].includes(parsed.protocol)) {
        const link = element('a', '', payload.url);
        link.href = parsed.href; link.target = '_blank'; link.rel = 'noopener noreferrer';
        const line = element('div', 'text');
        line.append(link);
        bubble.append(line);
      }
    } catch { /* malformed URLs stay in the journal payload */ }
  }
}
