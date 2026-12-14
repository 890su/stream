// Queue new local edits only and reconcile Google differences one field at a time.
import { googleConfig, captureConfig } from '../config.ts';
import type { JournalEvent } from '../contracts/validate.ts';
import { snapshot, type ContactJob } from '../store/contact-queue.ts';
import type { GoogleContactStore } from '../store/google-contacts.ts';
import { HttpError } from '../server/errors.ts';
import { compareContact, readSource, recordSource, type ContactAccess } from './contact-sync.ts';
import { remoteCopy } from './contact-import.ts';
import { createCopy } from './contact-account.ts';
import { CONTACT_FIELDS, type GoogleContact } from './people.ts';

export function trackEdit(service: GoogleContactStore, event: JournalEvent, writable: string[], destination?: string) {
  const change = event.payload.data?.contact as Record<string, unknown> | undefined;
  const person = event.payload.ref?.id;
  if (!change || !person || change.link || !writable.length) return;
  const queue = service.queue;
  const copies = service.copies().filter((c) => c.personId === person);
  if (change.google_destination !== undefined) destination = writable.find((account) => account === change.google_destination);
  if (change.op === 'create' && destination && !copies.length && !queue.get(destination, person)) queue.create(destination, person);
  const props = { ...change, ...(change.profile as object ?? {}) };
  const fields = Object.entries(googleConfig.contact_fields).filter(([key]) => key in props).map(([, field]) => field);
  // A shared phone can link differently populated Google copies to one source. A field
  // with no common baseline needs review before replacing either account's own values.
  const linked = copies.filter((c) => !c.deleted);
  const divergent = fields.filter((field) => field !== 'userDefined' &&
    new Set(linked.map((c) => snapshot(c, field))).size > 1);
  for (const account of writable) {
    const active = copies.filter((c) => c.account === account && !c.deleted);
    if (change.status === 'deleted') queue.remove(account, person);
    else if (active.length <= 1) queue.change(account, person, fields, active[0], divergent);
  }
}

async function applyEdit(job: ContactJob, deps: ContactAccess) {
  const { person: id, identity, account } = job;
  const queue = deps.store.googleContacts.queue;
  const { copy, remote, person, url, headers } = await readSource(job, account, deps);
  if (queue.get(account, id)?.revision !== job.revision) return;
  const fresh = remoteCopy(remote, identity, id);
  const review = compareContact(person, remote, []);
  const ready: string[] = [], equal: string[] = [], conflicts: string[] = [];
  for (const [field, baseline] of Object.entries(job.fields)) {
    if (!review.rows.some((r) => r.key === field)) equal.push(field);
    else if (snapshot(fresh, field) !== baseline) conflicts.push(captureConfig.contact_sync[field]!);
    else ready.push(field);
  }
  let saved = remote;
  if (ready.length) {
    const target = new URL(url.origin + url.pathname + ':updateContact');
    target.searchParams.set('updatePersonFields', ready.join(','));
    target.searchParams.set('personFields', CONTACT_FIELDS);
    target.searchParams.set('sources', 'READ_SOURCE_TYPE_CONTACT');
    const result = await deps.fetch(target, { method: 'PATCH', headers, body: JSON.stringify(review.push(ready)) });
    if (!result.ok) throw new HttpError(409, 'Google не принял правку. Сверьте данные');
    saved = await result.json() as GoogleContact;
  }
  if (ready.length || equal.length) {
    const sent = [...ready, ...equal];
    const updated = recordSource(account, id, saved, sent, deps, copy);
    queue.settle(job, sent, updated);
  }
  if (conflicts.length) throw new HttpError(409, 'Расхождение · ' + conflicts.join(', '));
}

export async function flushContacts(account: string, deps: ContactAccess, recovery = false) {
  if (!deps.writable) return;
  const service = deps.store.googleContacts;
  const queue = service.queue;
  for (const entry of queue.jobs(account)) {
    if (!deps.valid()) return;
    const job = queue.get(account, entry.person);
    if (!job || Boolean(job.sent) !== recovery) continue;
    try {
      if (job.marker) {
        await createCopy(job, deps);
      } else {
        const active = service.copies(account).some((c) => c.identity === job.identity && c.personId === job.person && !c.deleted);
        if (!active) { queue.remove(account, job.person); continue; }
        await applyEdit(job, deps);
      }
    } catch (error) {
      if (!deps.valid()) return;
      const latest = queue.get(account, job.person);
      if (latest) queue.put({ ...latest, issue: error instanceof HttpError ? error.message.slice(4) : 'Нет связи с Google. Повторим позже' });
    }
  }
}
