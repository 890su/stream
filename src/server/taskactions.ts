// Serves the common permission-filtered task-action API for the owner and invited people's existing app.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError } from './errors.ts';
import { json, readBody } from './body.ts';
import { config } from '../taskactions/contracts.ts';
import type { TaskActions } from '../taskactions/service.ts';

export async function taskActionRoutes(request: IncomingMessage, response: ServerResponse, path: string, user: string, actions: TaskActions): Promise<boolean> {
  const match = /^\/api\/tasks\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/actions$/.exec(path);
  if (!match) return false;
  if (request.method === 'GET') { json(response, 200, actions.describe(user, match[1]!)); return true; }
  if (request.method !== 'POST') throw new HttpError(405, 'Метод не поддерживается');
  let body: unknown;
  try { body = JSON.parse((await readBody(request, config.max_request_bytes)).toString('utf8')); }
  catch (error) { if (error instanceof HttpError) throw error; throw new HttpError(400, 'Некорректный JSON'); }
  json(response, 200, await actions.execute(user, match[1]!, body));
  return true;
}
