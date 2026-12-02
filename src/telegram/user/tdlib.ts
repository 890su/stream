import { configure, createBareClient, execute } from 'tdl';
import { getTdjson } from 'prebuilt-tdlib';
import type { TgApi } from './types.ts';

// The only file that imports TDLib (CONCEPT.md §8.2.1): one session behind the narrow TgApi interface. The database and
// the session keys live in the directory the client gives TDLib (the data volume, never git). TDLib's own log is
// silenced to errors: its lines may carry names and texts.
let configured = false;

export const createTdlib = (): TgApi => {
  if (!configured) {
    configure({ tdjson: getTdjson() });
    execute({ _: 'setLogVerbosityLevel', new_verbosity_level: 1 });
    configured = true;
  }
  const client = createBareClient();
  return {
    invoke: (request) => client.invoke(request as never) as Promise<Record<string, any>>,
    onUpdate: (fn) => { client.on('update', fn as never); },
    // An `error` event nobody listens to would stop the whole server.
    onError: (fn) => { client.on('error', fn); },
    close: () => client.close(),
  };
};
