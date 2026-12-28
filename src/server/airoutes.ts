// The owner's ✨ buttons: the triage of a conversation again, a reply draft or a translation, a closing report and a phrase
// of the work log laid out, a record checked against its conversations. Each needs the AI key (src/server/connectors.ts).
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { JournalStore } from '../store/store.ts';
import type { LiveFeed } from './live.ts';
import type { createConnections } from './connectors.ts';
import { HttpError } from './errors.ts';
import { json, readBody } from './body.ts';
import { retriage } from '../tasks/retriage.ts';
import { recheck } from '../tasks/recheck.ts';
import { readReport } from '../tasks/reportread.ts';
import { readWorks } from '../tasks/workread.ts';
import { draftAssist } from '../tasks/draft.ts';

const NO_KEY = 'Нет ключа ИИ — введите его в «Настройках» (Разбор задач)';

// true — the route was one of these.
export async function aiRoutes(request: IncomingMessage, response: ServerResponse, path: string, { store, live, connections }: { store: JournalStore; live: LiveFeed; connections: ReturnType<typeof createConnections> }): Promise<boolean> {
  if (request.method !== 'POST') return false;
  // «✨ Разобрать заново» (src/tasks/retriage.ts): the open conversation's last session goes to the AI again.
  if (path === '/api/triage/again') {
    if (!connections.triage || !connections.isOn('ai_triage')) throw new HttpError(409, 'Разбор задач выключен в «Настройках»');
    if (!connections.triage.canRun) throw new HttpError(409, NO_KEY);
    let body: { ids?: unknown };
    try { body = JSON.parse((await readBody(request, 64 * 1024)).toString('utf8') || '{}'); } catch { throw new HttpError(400, 'Некорректный JSON'); }
    const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === 'string').slice(0, 2000) : [];
    if (!ids.length) throw new HttpError(400, 'Нужны ids — сообщения беседы');
    json(response, 200, await retriage({ store, live, triage: connections.triage, ids }));
    return true;
  }
  // ✨ «Подсказать ответ» and «Перевести» (src/tasks/draft.ts): the conversation and the typed text; the text comes back.
  if (path === '/api/ai/draft') {
    const writer = connections.writer();
    if (!writer) throw new HttpError(409, NO_KEY);
    let body: { mode?: unknown; ids?: unknown; draft?: unknown; options?: unknown };
    try { body = JSON.parse((await readBody(request, 128 * 1024)).toString('utf8') || '{}'); } catch { throw new HttpError(400, 'Некорректный JSON'); }
    if (body.mode !== 'reply' && body.mode !== 'translate' && body.mode !== 'transform') throw new HttpError(400, 'mode — reply или translate');
    const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === 'string').slice(-200) : [];
    json(response, 200, await draftAssist({ store, writer, mode: body.mode, ids, draft: typeof body.draft === 'string' ? body.draft : '', options: body.options }));
    return true;
  }
  // «✨ Разобрать» in the closing report (src/tasks/reportread.ts): the owner's text laid out over the report fields.
  if (path === '/api/tasks/report/read') {
    const reporter = connections.reporter();
    if (!reporter) throw new HttpError(409, NO_KEY);
    let body: { title?: unknown; text?: unknown; keys?: unknown };
    try { body = JSON.parse((await readBody(request, 64 * 1024)).toString('utf8') || '{}'); } catch { throw new HttpError(400, 'Некорректный JSON'); }
    const keys = Array.isArray(body.keys) ? body.keys.filter((key): key is string => typeof key === 'string').slice(0, 20) : [];
    json(response, 200, await readReport({ store, reader: reporter, title: typeof body.title === 'string' ? body.title : '', text: typeof body.text === 'string' ? body.text : '', keys }));
    return true;
  }
  // A phrase of the work log laid out into lines (src/tasks/workread.ts); the client saves them.
  if (path === '/api/tasks/works/read') {
    const reader = connections.workReader();
    if (!reader) throw new HttpError(409, NO_KEY);
    let body: Record<string, unknown>;
    try { body = JSON.parse((await readBody(request, 64 * 1024)).toString('utf8') || '{}') ?? {}; } catch { throw new HttpError(400, 'Некорректный JSON'); }
    const said = (key: string) => (typeof body[key] === 'string' ? body[key] as string : '');
    json(response, 200, await readWorks({ store, reader, title: said('title'), text: said('text'), currency: said('currency'), types: body.types }));
    return true;
  }
  // «✨ Сверить с перепиской» (src/tasks/recheck.ts): the record's conversations to the AI; only proposals come back.
  const recheckOf = /^\/api\/tasks\/([0-9a-f-]{36})\/recheck$/i.exec(path);
  if (recheckOf) {
    if (!connections.triage || !connections.isOn('ai_triage')) throw new HttpError(409, 'Разбор задач выключен в «Настройках»');
    const rechecker = connections.rechecker();
    if (!rechecker) throw new HttpError(409, NO_KEY);
    json(response, 200, await recheck({ store, live, rechecker, taskId: recheckOf[1]!.toLowerCase() }));
    return true;
  }
  return false;
}
