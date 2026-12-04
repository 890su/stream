// Checks structured rich-text fallback consistency without accepting or rendering arbitrary HTML.
import { HttpError } from '../server/errors.ts';
import type { JournalEvent } from './validate.ts';
export interface RichDocument { version: 1; blocks: { type: string; runs: { text: string; marks?: string[] }[]; rows?: string[][] }[] }
export function richText(document: RichDocument): string {
  return document.blocks.map((block, index) => block.type === 'table' ? (block.rows ?? []).map((row) => row.join('\t')).join('\n')
    : `${block.type === 'bullet' ? '• ' : block.type === 'ordered' ? `${index + 1}. ` : ''}${block.runs.map((run) => run.text).join('')}`).join('\n');
}
export function checkRichText(event: JournalEvent): void {
  const document = event.payload.data?.rich_text as RichDocument | undefined;
  if (!document) return;
  if (!['text', 'photo', 'file', 'link', 'correction'].includes(event.kind)
    || (event.kind === 'correction' && event.payload.data?.op !== 'edit')) throw new HttpError(400, 'Форматированный документ допустим только у сообщения или его правки');
  if (richText(document).trim() !== (event.payload.text ?? '').trim()) throw new HttpError(400, 'Текст документа не совпадает с текстом сообщения');
}
