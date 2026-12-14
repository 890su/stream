// The tasks other people gave me, as the server shows them (/api/shared, CONCEPT.md §2.16): asked for whole on every connection and on the
// signal «shared» of the live feed, kept on the device for work without a network. What is no longer in the answer is gone from here.
import { getSetting, setSetting } from './db.js';

export const EMPTY = Object.freeze({ me: null, name: '', people: [], tasks: [] });
let current = null; // { generation, data }
let text = '';

// { generation, data } — `generation` grows with every change, so the model knows when to be built anew (feedmodel.js).
export async function sharedNow() {
  if (!current) {
    const saved = await getSetting('shared').catch(() => null);
    current ??= { generation: 0, data: saved ?? EMPTY };
    text ||= saved ? JSON.stringify(saved) : '';
  }
  return current;
}
export const sharedData = () => current?.data ?? EMPTY; // what was read last, for the places that cannot wait

let asking = null;
let again = false;
// Asks the server; resolves to whether something changed. A call during a request is answered by one more request after it.
export function refreshShared(request = fetch) {
  if (asking) { again = true; return asking; }
  asking = (async () => {
    let changed = false;
    do {
      again = false;
      const token = await getSetting('ownerToken');
      if (!token) return changed;
      const response = await request('/api/shared', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      if (!response.ok) return changed; // an older server, or no access: what is here stays
      const data = await response.json();
      const next = JSON.stringify(data);
      await sharedNow();
      if (next === text) continue;
      await setSetting('shared', data);
      text = next;
      current = { generation: current.generation + 1, data };
      changed = true;
    } while (again);
    return changed;
  })().catch(() => false).finally(() => { asking = null; });
  return asking;
}
