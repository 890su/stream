// Nightly backup entry point: copies the database and media into a dated folder (deploy/stream-backup.timer).
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { JournalStore } from './store/store.ts';
import { AccessStore } from './people/access.ts';
import { Spaces } from './people/spaces.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const root = process.argv[2];
if (!root) throw new Error('Usage: node src/backup.ts <backup-directory>');
const destination = resolve(root);
mkdirSync(destination, { recursive: true });
const snapshot = join(destination, new Date().toISOString().replaceAll(':', '-'));
const dataDir = resolve(process.env.DATA_DIR || 'data');
const store = new JournalStore(dataDir);
try { store.backupTo(snapshot); } finally { store.close(); }
// The tasks app (CONCEPT.md §2.16): who has access, and every person's journal, at the same places as in the data folder.
const accessFile = join(dataDir, 'access.db');
let people = 0;
if (existsSync(accessFile)) {
  const access = new AccessStore(accessFile);
  const spaces = new Spaces(join(dataDir, 'people'));
  try { access.backupTo(join(snapshot, 'access.db')); people = spaces.backupTo(join(snapshot, 'people')); } finally { spaces.close(); access.close(); }
}
// The server's key for notifications (src/push/pusher.ts): with another one every phone would have to allow them again.
if (existsSync(join(dataDir, 'push.json'))) copyFileSync(join(dataDir, 'push.json'), join(snapshot, 'push.json'));
console.log(`Backup saved to ${snapshot}; people: ${people}`);
