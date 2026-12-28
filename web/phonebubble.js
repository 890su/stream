// Calls and SMS from the phone companion (CONCEPT.md §8.1): the header block inside a feed bubble.
// phoneLabel is pure (tested in node); phoneBlock builds the DOM. User content goes in through textContent only.
import { element } from './dom.js';
import { channelInfo, channelBadge } from './channels.js';

const CALL_TITLES = { in: 'Входящий', out: 'Исходящий', missed: 'Пропущенный', rejected: 'Отклонённый', unknown: 'Звонок' };

function duration(seconds) {
  if (seconds < 60) return `${seconds} с`;
  if (seconds < 3600) return seconds % 60 ? `${Math.floor(seconds / 60)} мин ${seconds % 60} с` : `${seconds / 60} мин`;
  const minutes = Math.round((seconds % 3600) / 60);
  return minutes ? `${Math.floor(seconds / 3600)} ч ${minutes} мин` : `${Math.floor(seconds / 3600)} ч`;
}

// { icon, title, who, number }: who is the name, else the number, else "Скрытый номер"; number only when known.
export function phoneLabel(event) {
  const data = event.kind === 'call' ? event.payload?.data?.call ?? {} : event.payload?.data?.sms ?? {};
  const number = (data.number ?? '').trim() || null;
  const who = (data.name ?? '').trim() || number || 'Скрытый номер';
  if (event.kind === 'sms') {
    const incoming = data.direction === 'in';
    return { icon: incoming ? 'sms-in' : 'sms-out', title: incoming ? 'Входящее SMS' : 'Отправленное SMS', who, number };
  }
  const direction = CALL_TITLES[data.direction] ? data.direction : 'unknown';
  const talked = (direction === 'in' || direction === 'out') && data.duration_s > 0;
  return { icon: direction === 'unknown' ? 'in' : direction, title: talked ? `${CALL_TITLES[direction]} · ${duration(data.duration_s)}` : CALL_TITLES[direction], who, number };
}

export const isPhoneEvent = (event) => event?.kind === 'call' || event?.kind === 'sms';

// The header of a call or SMS bubble. "Описать" uses the same data-continue hook as the continue icon (actions.js).
export function phoneBlock(view) {
  const label = phoneLabel(view.event);
  const box = element('div', 'phone-block');
  const head = element('div', `phone-head ${label.icon}`);
  head.append(channelBadge(channelInfo(view.event), undefined, 17), element('span', '', label.title));
  const who = element('div', 'phone-who');
  if (label.number) {
    const link = element('a', '', label.who);
    link.href = `tel:${label.number.replace(/[^\d+]/g, '')}`;
    who.append(link);
    if (label.who !== label.number) who.append(element('span', 'phone-number', label.number));
  } else who.textContent = label.who;
  box.append(head, who);
  if (view.event.kind === 'call') {
    const describe = element('button', 'phone-describe', 'Описать');
    describe.type = 'button';
    describe.dataset.continue = '';
    describe.setAttribute('aria-label', 'Описать звонок');
    box.append(describe);
  }
  return box;
}
