// The task card's talk (design 2026-11-25, 2026-12-06): the state behind the tiles (tasktalk.js talkNext) — one person's
// whole conversation or the task's comments; after each draw what the composer sends to (that chat or the task's
// comment) and its hint; the `read` mark when a person's whole conversation
// shows; a tile's channel chosen by a long press; «Ответить» and the long-press list «Кому отправить» on «Отправить» —
// each leaves only that person chosen; a swipe opens the next interlocutor's whole conversation. A recipient the owner
// picks in «связь» wins: a task participant becomes the one chosen, anyone else clears the tiles.
import { talkNext, recipientOptions, partyOfChat, recipientHint } from './tasktalk.js';
import { conversationParty, frontOrder, writeOrder } from './cardtalk.js';
import { chatOf } from './projection.js';
import { readMark } from './convquick.js';
import { makeCorrection } from './shared.js';
import { openRecipientSheet } from './recipientsheet.js';

// `conversations()` — the feed's; `taskId()` — the open card's task; `redraw()` — draws the card now; `showTalk()` —
// draws it with the cuts folded and the newest messages in view; `onComments()` — the card's «Процесс», where a comment is
// written (owner, 2026-12-19: the «Комментарии» tile is gone).
export function setupCardTalk({ composer, notify, conversations, taskId, redraw, showTalk, onComments = () => {} }) {
  let state = null; // the talk of the open card; null — no card
  let drawn = null; // what the last draw returned (taskdetails.js): { talk, chats, chatOf, parties, name, conversation, comments }
  let replyKey; // the single chat put into the composer (undefined — none yet: the first draw applies)
  let before = null; // the composer's recipient when the card opened, given back when it closes
  let swipedTo = null; // after a swipe the chosen tile goes leftmost once the owner types
  let outside = null; // a recipient the owner picked in «связь» who is not one of the task's people
  const marked = new Set(); // `read` marks sent (one per message id)

  const steer = (chat) => {
    const key = chat?.key ?? null;
    if (key === replyKey) return;
    replyKey = key;
    composer.chat(chat ?? null);
  };
  const markRead = (conversation) => {
    const id = readMark(conversation);
    if (!id || marked.has(id)) return;
    marked.add(id);
    composer.queue(makeCorrection(id, 'read')).catch((error) => { marked.delete(id); notify(error.message); });
  };
  const act = (action) => { state = talkNext(state, action); return state; };

  composer.onRecipient((chat) => {
    if (!state || !drawn) return;
    const party = partyOfChat(chat, drawn.parties, conversations());
    // A person with no tile to choose (muted, no reachable chat) is kept like an outsider: the pick stays the recipient.
    const tile = party && drawn.chatOf(party) ? party : null;
    outside = tile ? null : chat;
    if (tile) act({ type: 'only', party: tile, channel: chat.key });
    else { act({ type: 'only', party: null }); replyKey = null; composer.dropDefault(); } // the pick stays, no tile
    redraw();
  });

  document.querySelector('#message').addEventListener('input', () => {
    if (!swipedTo || !state || state.party !== swipedTo) { swipedTo = null; return; }
    const order = frontOrder(state.order, swipedTo, true);
    swipedTo = null;
    state.swiped = false;
    writeOrder(taskId(), order);
    redraw();
  });

  return {
    state: () => state,
    // The card opens over no card: the composer's recipient is kept to give back.
    enter() { before = composer.recipient() ?? null; composer.dropReply(); replyKey = undefined; },
    // Another task: a fresh talk — the last writer's chat (talkResolve).
    reset() { state = { order: [], swiped: false }; drawn = null; swipedTo = null; outside = null; },
    leave() {
      state = null;
      drawn = null;
      swipedTo = null;
      outside = null;
      composer.dropReply();
      composer.chooseMany([]);
      if (replyKey !== undefined) composer.chat(before); // back to what it was before the card
      replyKey = undefined;
      before = null;
    },
    commenting: () => Boolean(drawn?.comments),
    // The chosen tile switched off: the input writes a note into the shown chat, linked to the task too (taskdetails.js).
    chatNote: () => Boolean(state?.off && drawn?.conversation),
    noteTarget: () => (state?.off ? drawn?.conversation?.views?.filter((view) => !view.deleted).at(-1) ?? null : null),
    // After a draw: the state as drawn, the composer's recipients and hint, the read mark of a whole conversation.
    apply(result) {
      drawn = result;
      state = { ...result.talk, order: result.order, swiped: state?.swiped ?? false };
      if (outside && (result.chats.length || composer.recipient()?.key !== outside.key)) outside = null;
      composer.hint(outside ? recipientHint(outside.key, null, outside.title, outside) : result.hint);
      if (result.chats.length > 1) { composer.chooseMany(result.chats); steer(null); composer.dropReply(); } else { composer.chooseMany([]); steer(result.chats[0] ?? null); }
      if (state.scope === 'chat' && result.conversation) markRead(result.conversation);
    },
    // A tap on a tile: that person's conversation.
    tap(party) {
      if (!state) return;
      state = talkNext(state, { type: 'tap', party });
      swipedTo = null;
      state.swiped = false;
      if (state.order.includes(party)) writeOrder(taskId(), frontOrder(state.order, party, true));
      showTalk();
    },
    // The tiles (owner, 2026-12-06): «Комментарии» — the task's comments, the input writes one; a person — their whole
    // chat, the input answers them.
    feed() { if (!state) return; act({ type: 'comments' }); swipedTo = null; onComments(); },
    open(party) {
      if (!state) return;
      if (party === state.party && !state.off && drawn?.chatOf(party)) { act({ type: 'off' }); redraw(); return; }
      if (!drawn?.chatOf(party)) { notify('С ним нет чата для ответа — сообщение станет комментарием'); }
      act({ type: 'swipe', party });
      state.swiped = false;
      swipedTo = null;
      showTalk();
    },
    // A swipe: the next interlocutor's whole conversation, the tiles keep their places until the owner types.
    swipe(step) {
      if (!state) return false;
      const { order, party } = state;
      const index = order.indexOf(party);
      if (order.length < 2 || index < 0) return false;
      const next = order[(index + step + order.length) % order.length];
      act({ type: 'swipe', party: next });
      state.swiped = true;
      swipedTo = next;
      showTalk();
      return true;
    },
    // «Ответить» in the message menu: that person alone, through the chat of the message, and the quote.
    reply(view) {
      if (!state) return;
      const conversation = conversations().find((item) => item.views.some((each) => each.id === view.id));
      const party = conversation ? conversationParty(conversation) : null;
      if (party) { act({ type: 'only', party, channel: chatOf(view.event)?.key }); redraw(); }
      composer.reply(view);
    },
    // The long press on «Отправить»: the card's people with each of their chats, and the comment.
    recipients() {
      if (!state || !drawn) return null;
      return recipientOptions(drawn.parties, conversations(), drawn.name).map((option) => ({ label: option.label, choose: () => {
        if (!state) return false; // a sheet left over a closed card: nothing to choose or send
        act({ type: 'only', party: option.party, channel: option.chat?.key });
        outside = null; // the list's choice replaces a pick made in «связь»; the comment option leaves no recipient
        if (!option.chat) { composer.choose(null); onComments(); }
        redraw();
        if (option.chat) composer.choose(option.chat);
      } }));
    },
    // The long press on a tile with two or more chats: which one the messages go through.
    channel(party) {
      if (!state || !drawn) return false;
      const options = recipientOptions([party], conversations(), drawn.name).filter((option) => option.chat);
      if (options.length < 2) return false;
      openRecipientSheet(options, (option) => { if (!state) return; act({ type: 'channel', party, key: option.chat.key }); redraw(); }, 'Канал');
      return true;
    },
  };
}
