// Telegram messages in the feed (CONCEPT.md §8.2): the header — the channel's icon with its caption, then the chat's name, forwards, files that were
// not downloaded, and the delivery state of a reply sent from the feed. Labels are pure (tested in node);
// the blocks build DOM. User content goes in through textContent only.

import { icon } from './icons.js';
import { channelInfo, channelBadge } from './channels.js';
import { applyReceipt } from './receipts.js';
import { partyName } from './parties.js';

let accounts = {}; // account -> { title }, from /capture-config.json
let smsDelay = 60; // s an SMS reply waits before the phone takes it (registry/capture.json `sms_delay_s`)
let cancelSend = null; // «Отменить» under a waiting SMS (app.js)

export function setAccounts(map) { accounts = map ?? {}; }
export function setSmsDelay(seconds) { if (Number.isFinite(seconds) && seconds >= 0) smsDelay = seconds; }
export function onCancelSend(fn) { cancelSend = fn; }
// A WhatsApp account is named by its connector, `whatsapp_<account>` → «WhatsApp PL».
export const accountTitle = (account) => account === 'viber' ? 'Viber' : account === 'sms' ? 'SMS' : account === 'tasks' ? 'Задачи'
  : String(account).startsWith('email_') ? 'Почта'
  : String(account).startsWith('whatsapp_') ? `WhatsApp ${String(account).slice(9).toUpperCase()}`
  : accounts[account]?.title ?? `Telegram ${String(account).toUpperCase()}`;
export const accountKeys = () => Object.keys(accounts);
export const isMessenger = (event) => Boolean(event?.payload?.data?.telegram || event?.payload?.data?.viber || event?.payload?.data?.whatsapp || event?.payload?.data?.email || event?.payload?.data?.outbound);

const SKIPPED = { too_large: 'слишком большой', unsupported: 'формат не сохраняется', failed: 'не скачался' };
const DELIVERY = { proposed: 'ждёт подтверждения', approved: 'отправляется…', running: 'отправляется…', done: '✓ в Telegram', failed: 'не отправлено', rejected: 'отменено' };
const DONE_IN = { viber: '✓ в Viber', sms: '✓ отправлено SMS' };
// An SMS goes out from the phone (CONCEPT.md §8.1): until the phone takes it, it waits for the phone.
const SMS_WAITING = { approved: 'ждёт телефон', running: 'телефон отправляет…' };

function sizeLabel(bytes) {
  if (!bytes) return '';
  return bytes < 1024 * 1024 ? ` ${Math.max(1, Math.round(bytes / 1024))} КБ` : ` ${(bytes / 1024 / 1024).toFixed(1)} МБ`;
}

function fileWord(mime = '') {
  return mime.startsWith('video/') ? 'Видео' : mime.startsWith('audio/') ? 'Аудио' : mime.startsWith('image/') ? 'Фото' : 'Файл';
}

// { head, incoming, outbound, forward, skipped, chat } for a Telegram message or a reply sent to Telegram.
export function messengerLabel(event) {
  const data = event?.payload?.data ?? {};
  if (data.outbound) {
    const account = data.outbound.connector.replace(/^telegram_/, '');
    // `by` — a person of the tasks app wrote this answer to a task's client (tasks app manager, stage 2).
    return { head: `→ ${accountTitle(account)} · ${data.outbound.chat_title || 'чат'}`, lead: '→ ', rest: data.outbound.chat_title || 'чат', incoming: false, outbound: true, forward: null, skipped: null, by: data.outbound.by ? partyName(data.outbound.by) : null };
  }
  if (data.viber) {
    const v = data.viber;
    const rest = `${v.chat}${v.phone && v.phone !== v.chat ? ` · ${v.phone}` : ''}`;
    return { head: `Viber · ${rest}`, lead: '', rest, incoming: event.author !== 'me', outbound: false, forward: null, skipped: null };
  }
  // A letter: «Почта · name <address>» and its subject (CONCEPT.md §8.5).
  if (data.email) {
    const m = data.email;
    const who = event.author === 'me' ? `→ ${m.address}` : m.from_name ? `${m.from_name} <${m.address}>` : m.address;
    const rest = `${who}${m.subject ? ` · «${m.subject}»` : ''}`;
    return { head: `Почта · ${rest}`, lead: '', rest, incoming: event.author !== 'me', outbound: false, forward: null, skipped: null };
  }
  if (data.whatsapp) {
    const w = data.whatsapp;
    const rest = `${w.chat}${w.phone && w.phone !== w.chat ? ` · ${w.phone}` : ''}`;
    return { head: `${accountTitle(`whatsapp_${w.account}`)} · ${rest}`, lead: '', rest, incoming: event.author !== 'me', outbound: false, forward: null, skipped: null };
  }
  const t = data.telegram;
  if (!t) return null;
  const chat = t.chat_title || t.from_name || 'чат';
  const author = t.chat_type === 'group' && event.author !== 'me' && t.from_name ? ` · ${t.from_name}` : '';
  const forward = t.forward ? `Переслано${t.forward.from_name ? ` от ${t.forward.from_name}` : ''}` : null;
  const skipped = t.media_skipped
    ? `${fileWord(t.media_skipped.mime)}${t.media_skipped.name ? ` «${t.media_skipped.name}»` : ''}${sizeLabel(t.media_skipped.size_bytes)} — ${SKIPPED[t.media_skipped.reason] ?? 'не скачан'}`
    : null;
  return { head: `${accountTitle(t.account)} · ${chat}${author}`, lead: '', rest: `${chat}${author}`, incoming: event.author !== 'me', outbound: false, forward, skipped };
}

export const deliveryText = (delivery) => (delivery?.connector === 'sms' && SMS_WAITING[delivery.status]) || (delivery?.status === 'done'
  && (DONE_IN[delivery.connector] ?? (String(delivery.connector).startsWith('whatsapp_') ? '✓ в WhatsApp' : String(delivery.connector).startsWith('email_') ? '✓ отправлено письмом' : null))) || DELIVERY[delivery?.status] || '';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// The header of a messenger bubble. A tap on the chat name shows the whole chat (data-chat-open, app.js).
export function messengerBlock(view) {
  const label = messengerLabel(view.event);
  const box = element('div', 'tg-block');
  // The channel as its small coloured icon with the short caption (channels.js), then the chat; the full line is the
  // accessible name.
  const head = element('button', 'tg-head');
  head.append(label.lead, channelBadge(channelInfo(view.event), undefined, 14), element('span', 'tg-head-text', label.rest));
  head.type = 'button';
  head.dataset.chatOpen = '';
  head.setAttribute('aria-label', `Показать переписку: ${label.head}`);
  head.dataset.channel = label.head.replace(/^→\s*/, ''); // a series shows it once (chathead.js seriesHeads)
  box.append(head);
  if (label.by) box.append(element('div', 'tg-by', `Ответ: ${label.by}`));
  if (label.forward) box.append(element('div', 'tg-forward', label.forward));
  if (label.skipped) box.append(element('div', 'tg-skipped', label.skipped));
  return box;
}

// Seconds an SMS reply still waits before the phone may take it (0 — the phone may take it now, or it is not one).
export function smsWaitLeft(view, now = Date.now()) {
  if (view?.delivery?.connector !== 'sms' || view.delivery.status !== 'approved') return 0;
  const left = Math.ceil((Date.parse(view.event.ts) + smsDelay * 1000 - now) / 1000);
  return Number.isFinite(left) ? Math.max(0, Math.min(smsDelay, left)) : 0;
}

// «SMS через 45 с · Отменить», counting down by itself; at 0 it says the delivery state again.
function smsCountdown(view) {
  const line = element('div', 'tg-delivery approved sms-wait');
  const label = element('span', 'sms-wait-text');
  const cancel = element('button', 'link-button', 'Отменить');
  cancel.type = 'button';
  cancel.onclick = (event) => { event.stopPropagation(); cancel.disabled = true; cancelSend?.(view); };
  line.append(label, ' · ', cancel);
  const tick = () => {
    if (line.isConnected) line.dataset.shown = '1';
    else if (line.dataset.shown) { clearInterval(timer); return; } // the bubble was drawn again: that one counts now
    const left = smsWaitLeft(view);
    if (!left) { clearInterval(timer); line.className = 'tg-delivery approved'; line.replaceChildren(deliveryText(view.delivery)); return; }
    label.textContent = `SMS уйдёт через ${left} с`;
  };
  const timer = setInterval(tick, 1000);
  tick();
  return line;
}

// Under a reply sent to Telegram: its delivery, with «Повторить» when it failed; delivered / read once a receipt came.
export function deliveryLine(view) {
  const at = view.event.payload.data?.outbound?.send_at;
  if (at && view.delivery.status === 'approved') {
    const line = element('div', 'tg-delivery approved', `Отправка ${new Date(at).toLocaleString('ru')}`);
    const cancel = element('button', 'link-button', 'Отменить'); cancel.type = 'button';
    cancel.onclick = (event) => { event.stopPropagation(); cancelSend?.(view); };
    line.append(' · ', cancel); return line;
  }
  if (smsWaitLeft(view)) return smsCountdown(view);
  const line = element('div', `tg-delivery ${view.delivery.status}`, deliveryText(view.delivery));
  if (view.delivery.status === 'done' && view.receipt) applyReceipt(line, view.receipt, deliveryText(view.delivery)); // ✓✓ (CONCEPT.md §8.4)
  if (view.delivery.status === 'failed') {
    line.prepend(icon('alert', 'delivery-alert')); // not sent — red with a mark, not one more grey line (review step 5, U-5)
    if (view.delivery.error) line.title = view.delivery.error;
    if (view.delivery.action) {
      const retry = element('button', 'link-button', 'Повторить');
      retry.type = 'button';
      retry.dataset.retry = view.delivery.action;
      line.append(' · ', retry);
    }
  }
  return line;
}
