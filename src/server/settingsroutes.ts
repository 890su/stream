// The owner's switches and settings from the System screen: a connection on or off (src/switches.ts) and the settings
// of src/ownersettings.ts, one route each.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError } from './errors.ts';
import { json, readBody } from './body.ts';
import { ConnectorSwitches } from '../switches.ts';
import { OwnerSettings } from '../ownersettings.ts';

// true — the route was one of these.
export async function settingsRoutes(request: IncomingMessage, response: ServerResponse, path: string, { switches, settings }: { switches?: ConnectorSwitches; settings?: OwnerSettings }): Promise<boolean> {
  const toggle = /^\/api\/connectors\/([a-z_]+)$/.exec(path);
  if (toggle && request.method === 'POST') {
    if (!switches || !ConnectorSwitches.known(toggle[1]!)) throw new HttpError(404, 'Неизвестное подключение');
    let body: { on?: unknown };
    try { body = JSON.parse((await readBody(request, 1024)).toString('utf8') || '{}'); } catch { throw new HttpError(400, 'Некорректный JSON'); }
    if (typeof body.on !== 'boolean') throw new HttpError(400, 'Нужно on: true или false');
    switches.set(toggle[1]!, body.on);
    json(response, 200, { ok: true });
    return true;
  }
  // How the AI makes new tasks (design 2026-11-21): «ИИ предлагает — я подтверждаю» or «ИИ создаёт сразу».
  if (path === '/api/settings/triage-new-tasks' && request.method === 'POST') {
    if (!settings) throw new HttpError(404, 'Настройки недоступны');
    let body: { value?: unknown };
    try { body = JSON.parse((await readBody(request, 1024)).toString('utf8') || '{}'); } catch { throw new HttpError(400, 'Некорректный JSON'); }
    if (!OwnerSettings.isMode(body.value)) throw new HttpError(400, 'Нужно value: unconfirmed или confirmed');
    settings.setTriageNewTasks(body.value);
    json(response, 200, { ok: true });
    return true;
  }
  // How long a read conversation stays on the queue (design 2026-11-25): 0–30 days, 0 = never.
  if (path === '/api/settings/archive-read-days' && request.method === 'POST') {
    if (!settings) throw new HttpError(404, 'Настройки недоступны');
    let body: { value?: unknown };
    try { body = JSON.parse((await readBody(request, 1024)).toString('utf8') || '{}'); } catch { throw new HttpError(400, 'Некорректный JSON'); }
    if (!OwnerSettings.isArchiveDays(body.value)) throw new HttpError(400, 'Нужно число дней от 0 до 30');
    settings.setArchiveReadDays(body.value);
    json(response, 200, { ok: true });
    return true;
  }
  // Through which channels people of the tasks app answer clients (design 2026-12-25-tasks-app-manager, stage 2).
  if (path === '/api/settings/people-reply' && request.method === 'POST') {
    if (!settings) throw new HttpError(404, 'Настройки недоступны');
    let body: { value?: unknown };
    try { body = JSON.parse((await readBody(request, 16 * 1024)).toString('utf8') || '{}'); } catch { throw new HttpError(400, 'Некорректный JSON'); }
    try { settings.setPeopleReply(body.value); } catch (error) { throw new HttpError(400, error instanceof Error ? error.message : 'Не удалось сохранить'); }
    json(response, 200, { ok: true });
    return true;
  }
  // How channels look in the conversation list (2026-12-02): caption, colour, own icon per channel; the whole set at once.
  if (path === '/api/settings/channel-looks' && request.method === 'POST') {
    if (!settings) throw new HttpError(404, 'Настройки недоступны');
    let body: { value?: unknown };
    try { body = JSON.parse((await readBody(request, 512 * 1024)).toString('utf8') || '{}'); } catch { throw new HttpError(400, 'Некорректный JSON'); }
    try { settings.setChannelLooks(body.value); } catch (error) { throw new HttpError(400, error instanceof Error ? error.message : 'Не удалось сохранить'); }
    json(response, 200, { ok: true });
    return true;
  }
  return false;
}
