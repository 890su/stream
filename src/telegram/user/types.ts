// The narrow shapes the owner's own Telegram session works with (CONCEPT.md §8.2.1). Only src/telegram/user/tdlib.ts
// imports TDLib; everything else — and every test — sees these instead. TDLib objects are plain JSON (`_` names the
// type), so they stay loose here.

export type TdObject = Record<string, any>;

// One TDLib instance: requests with their answers, and the stream of updates.
export interface TgApi {
  invoke(request: TdObject): Promise<TdObject>;
  onUpdate(fn: (update: TdObject) => void): void;
  onError(fn: (error: unknown) => void): void;
  close(): Promise<void>;
}

export type TgFactory = () => TgApi | Promise<TgApi>;

// TDLib's message numbers carry the server number in the high bits; the Bot API (and so the journal ids) use the plain one.
export const SERVER_SHIFT = 1_048_576;
export const serverId = (tdId: number): number => Math.floor(tdId / SERVER_SHIFT);
export const isServerMessage = (tdId: number): boolean => tdId > 0 && tdId % SERVER_SHIFT === 0;

// Where a message's file goes: the limit, the accepted types, how to fetch it and where to keep it.
export interface TgFiles {
  limit: number;
  allowed(mime: string): boolean;
  download(fileId: number): Promise<Buffer>;
  store(sha256: string, mime: string, bytes: Buffer): void;
}

// A chat the session reads: a person or a group (never a bot, Saved Messages, a channel or a secret chat).
export interface ChatInfo { id: number; kind: 'private' | 'group'; title: string }

// Names of people and chats a message mentions (the forward's origin).
export interface Names { user(id: number): Promise<string>; chat(id: number): Promise<string> }
