// The journals of the people of the tasks app (CONCEPT.md §2.16): `<DATA_DIR>/people/<id>/`, each an ordinary JournalStore with a
// live feed of its own, opened when first asked for. Nothing here can open the owner's journal.
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { JournalStore } from '../store/store.ts';
import { LiveFeed } from '../server/live.ts';

export interface Space { store: JournalStore; live: LiveFeed }
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class Spaces {
  #root: string;
  #open = new Map<string, Space>();
  zoneOf: ((person: string) => string) | null = null; // whose clock a person's repeats go by (src/share/setup.ts)
  constructor(root: string) { this.#root = root; }
  #path(person: string): string {
    if (!ID.test(person)) throw new Error('A space is named by a person id');
    return join(this.#root, person);
  }
  of(person: string): Space {
    let space = this.#open.get(person);
    if (!space) { space = { store: new JournalStore(this.#path(person)), live: new LiveFeed() }; this.#open.set(person, space); if (this.zoneOf) { const zoneOf = this.zoneOf; space.store.zone = () => zoneOf(person); } }
    return space;
  }
  // Bytes of files kept for a person; 0 before the first entry (no journal is made just to look).
  bytes(person: string): number { return existsSync(this.#path(person)) ? this.of(person).store.mediaBytes() : 0; }
  // Ends the open live connections: the access was closed or a device was dropped.
  hangUp(person: string): void { this.#open.get(person)?.live.close(); }
  remove(person: string): void {
    const space = this.#open.get(person);
    space?.live.close();
    space?.store.close();
    this.#open.delete(person);
    rmSync(this.#path(person), { recursive: true, force: true });
  }
  backupTo(destination: string): number {
    if (!existsSync(this.#root)) return 0;
    const people = readdirSync(this.#root).filter((name) => ID.test(name));
    if (people.length) mkdirSync(destination);
    for (const person of people) this.of(person).store.backupTo(join(destination, person));
    return people.length;
  }
  close(): void { for (const space of this.#open.values()) { space.live.close(); space.store.close(); } this.#open.clear(); }
}
