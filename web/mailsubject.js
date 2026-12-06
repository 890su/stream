// The subject of a new letter (CONCEPT.md §8.5): a line over the input while the message goes to a mailbox and there is
// no letter to answer — a reply goes «Re: …» by itself (outbound.js mailSubject). `needsSubject` is pure (tested in node).
import { isMail } from './outbound.js';

// The line is shown when one of the chats is a mailbox without a letter to answer.
export const needsSubject = (chats = []) => chats.some((chat) => isMail(chat?.account) && !chat.subject);

export function createMailSubject(form, before) {
  const input = Object.assign(document.createElement('input'), { id: 'mail-subject', className: 'mail-subject', maxLength: 300, placeholder: 'Тема письма', hidden: true });
  input.setAttribute('aria-label', 'Тема письма');
  form.insertBefore(input, before);
  return {
    show(chats) { const on = needsSubject(chats); input.hidden = !on; if (!on) input.value = ''; },
    value: () => (input.hidden ? '' : input.value.trim()),
    clear() { input.value = ''; },
  };
}
