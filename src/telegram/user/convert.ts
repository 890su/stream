import { createHash } from 'node:crypto';
import type { Item } from '../ingest.ts';
import { isServerMessage, serverId, type ChatInfo, type Names, type TdObject, type TgFiles } from './types.ts';

// A TDLib message → the same item the bot's convert.ts makes (src/telegram/ingest.ts takes both), so a message read by
// the bot and by the session gets one journal event. Pure except for the callbacks: tests feed plain objects.

const iso = (unix: number) => new Date(unix * 1000).toISOString();
const ALBUM = /^-?[0-9]{1,20}$/;

// Messages that say something without text or a file.
function serviceText(content: TdObject): string | undefined {
  switch (content._) {
    case 'messageSticker': return `[стикер${content.sticker?.emoji ? ` ${content.sticker.emoji}` : ''}]`;
    case 'messageVenue': return `📍 ${content.venue?.title ?? ''} ${content.venue?.address ?? ''}`.trim();
    case 'messageLocation': return content.location ? `📍 ${Number(content.location.latitude).toFixed(5)}, ${Number(content.location.longitude).toFixed(5)}` : undefined;
    case 'messageContact': return `👤 ${[content.contact?.first_name, content.contact?.last_name].filter(Boolean).join(' ')} ${content.contact?.phone_number ?? ''}`.trim();
    case 'messagePoll': return `📊 ${content.poll?.question?.text ?? content.poll?.question ?? ''}`.trim();
    default: return undefined;
  }
}

interface FileOf { id: number; mime: string; size: number; kind: 'photo' | 'voice' | 'file'; duration?: number; name?: string }

// The one file of a message.
function fileOf(content: TdObject): FileOf | undefined {
  const sized = (file: TdObject | undefined) => Number(file?.size || file?.expected_size || 0);
  switch (content._) {
    case 'messagePhoto': {
      const largest = content.photo?.sizes?.at(-1)?.photo;
      return largest ? { id: largest.id, mime: 'image/jpeg', size: sized(largest), kind: 'photo' } : undefined;
    }
    case 'messageVoiceNote': return { id: content.voice_note.voice.id, mime: content.voice_note.mime_type || 'audio/ogg', size: sized(content.voice_note.voice), kind: 'voice', duration: content.voice_note.duration };
    case 'messageVideoNote': return { id: content.video_note.video.id, mime: 'video/mp4', size: sized(content.video_note.video), kind: 'file', duration: content.video_note.duration };
    case 'messageVideo': return { id: content.video.video.id, mime: content.video.mime_type || 'video/mp4', size: sized(content.video.video), kind: 'file', duration: content.video.duration, name: content.video.file_name };
    case 'messageAnimation': return { id: content.animation.animation.id, mime: content.animation.mime_type || 'video/mp4', size: sized(content.animation.animation), kind: 'file', duration: content.animation.duration, name: content.animation.file_name };
    case 'messageAudio': return { id: content.audio.audio.id, mime: content.audio.mime_type || 'audio/mpeg', size: sized(content.audio.audio), kind: 'file', duration: content.audio.duration, name: content.audio.file_name };
    case 'messageDocument': {
      const mime = content.document.mime_type || 'application/octet-stream';
      return { id: content.document.document.id, mime, size: sized(content.document.document), kind: mime.startsWith('image/') ? 'photo' : 'file', name: content.document.file_name };
    }
    default: return undefined;
  }
}

async function forwardOf(info: TdObject | undefined, names: Names): Promise<Record<string, unknown> | undefined> {
  const origin = info?.origin;
  if (!origin) return undefined;
  const result: Record<string, unknown> = { date: iso(info!.date) };
  if (origin._ === 'messageOriginUser') { result.from_id = String(origin.sender_user_id); result.from_name = await names.user(origin.sender_user_id); }
  else if (origin._ === 'messageOriginHiddenUser') result.from_name = origin.sender_name;
  else if (origin._ === 'messageOriginChat') { result.from_id = String(origin.sender_chat_id); result.from_name = await names.chat(origin.sender_chat_id); }
  else if (origin._ === 'messageOriginChannel') { result.from_id = String(origin.chat_id); result.from_name = await names.chat(origin.chat_id); }
  return result;
}

export const textOf = (content: TdObject): string => content.text?.text ?? content.caption?.text ?? serviceText(content) ?? '';

// `from` — the sender's name (a person in a group or the other side of a chat; mine when `out`).
export async function toItem(message: TdObject, chat: ChatInfo, from: { id: string; name: string }, names: Names, files: TgFiles, edited = false): Promise<Item | null> {
  if (!isServerMessage(message.id)) return null;      // a message still being sent has no number yet
  const content: TdObject = message.content ?? {};
  const text = textOf(content);
  const item: Item = {
    chat_id: String(chat.id), chat_type: chat.kind, chat_title: chat.title,
    message_id: serverId(message.id), date: iso(message.date), out: Boolean(message.is_outgoing), text,
    from_id: from.id, from_name: from.name,
  };
  if (edited) { item.edit_date = iso(message.edit_date || message.date); return item; }
  if (message.reply_to?._ === 'messageReplyToMessage' && message.reply_to.message_id && (!message.reply_to.chat_id || message.reply_to.chat_id === chat.id)) {
    item.reply_to_message_id = serverId(message.reply_to.message_id);
  }
  const forward = await forwardOf(message.forward_info, names);
  if (forward) item.forward = forward;
  const album = String(message.media_album_id ?? '0');
  if (album !== '0' && ALBUM.test(album)) item.album_id = album;
  const file = fileOf(content);
  if (file) {
    item.kind = file.kind;
    const skip = !files.allowed(file.mime) ? 'unsupported' : file.size && file.size > files.limit ? 'too_large' : null;
    if (skip) item.media_skipped = { reason: skip, mime: file.mime, ...(file.size ? { size_bytes: file.size } : {}), ...(file.name ? { name: file.name } : {}) };
    else {
      try {
        const bytes = await files.download(file.id);
        const sha = createHash('sha256').update(bytes).digest('hex');
        files.store(sha, file.mime, bytes);
        item.media = [{ media_id: sha, mime: file.mime, size_bytes: bytes.length, ...(file.duration ? { duration_s: file.duration } : {}) }];
      } catch {
        item.media_skipped = { reason: 'failed', mime: file.mime };
      }
    }
  } else item.kind = 'text';
  if (!text && !file) return null;      // joins, pins, title changes
  return item;
}
