// Who else is linked to the selected task of an open conversation (owner, 2026-12-02; 2026-12-30 — the selected task,
// chattask.js): the line of the task's chats in the head (peoplerow.js) shows everybody of that task — one tile more per person who talks in another
// conversation: the task's roles and the authors of its messages. A tap opens that conversation with their chat chosen.
// The same people as in the task card (cardtalk.js, tasktalk.js); a person with no chat to answer in has no tile. Pure.
import { participants } from './participants.js';
import { messageParties, partyConversation } from './cardtalk.js';
import { cardChat } from './tasktalk.js';
import { PARTY_LABELS } from './parties.js';

// [{ key — their conversation, chat — the one to answer in, party }], the latest chat first; `conversation` — the open one.
export function taskPeople(task, conversation, conversations) {
  if (!task || !conversation) return [];
  const ids = new Set(task.messages ?? []);
  const taskViews = conversations.flatMap((item) => item.views).filter((view) => ids.has(view.id));
  const parties = [...new Set([...participants(task).map((item) => item.party), ...messageParties(task, conversations)])];
  const seen = new Set([conversation.key]);
  const others = [];
  for (const party of parties) {
    if (Object.hasOwn(PARTY_LABELS, party)) continue;
    const theirs = partyConversation(party, conversations);
    if (!theirs || seen.has(theirs.key)) continue;
    const chat = cardChat(party, { taskViews, conversations });
    if (!chat) continue;
    seen.add(theirs.key);
    others.push({ key: theirs.key, chat, party });
  }
  return others.sort((a, b) => String(b.chat.last ?? '').localeCompare(String(a.chat.last ?? '')));
}
