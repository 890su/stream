// Reads all pages of a Google Contacts change set before returning its next sync token.
import type { Fetch } from './oauth.ts';

const CONNECTIONS = 'https://people.googleapis.com/v1/people/me/connections';
export const CONTACT_FIELDS = 'metadata,names,phoneNumbers,emailAddresses,addresses,organizations,biographies,userDefined';

export interface GoogleContact {
  resourceName: string;
  clientData?: { key: string; value: string }[];
  etag?: string;
  metadata?: {
    deleted?: boolean;
    previousResourceNames?: string[];
    sources?: { type: string; id: string; etag?: string; updateTime?: string }[];
  };
  names?: { displayName?: string; givenName?: string; familyName?: string; middleName?: string }[];
  phoneNumbers?: { value?: string; canonicalForm?: string }[];
  emailAddresses?: { value?: string }[];
  addresses?: { formattedValue?: string }[];
  organizations?: { name?: string; title?: string }[];
  biographies?: { value?: string }[];
  userDefined?: { key?: string; value?: string }[];
}

interface Page {
  connections?: GoogleContact[];
  nextPageToken?: string;
  nextSyncToken?: string;
}

export interface ContactChanges {
  contacts: GoogleContact[];
  syncToken: string;
  full: boolean;
}

class ExpiredSyncToken extends Error {}

async function readPages(fetch: Fetch, accessToken: string, syncToken?: string, mask = CONTACT_FIELDS): Promise<ContactChanges> {
  const url = new URL(CONNECTIONS);
  url.searchParams.set('personFields', mask);
  url.searchParams.set('sources', 'READ_SOURCE_TYPE_CONTACT');
  url.searchParams.set('requestSyncToken', 'true');
  if (syncToken) url.searchParams.set('syncToken', syncToken);
  const contacts: GoogleContact[] = [];
  const seenPages = new Set<string>();
  while (true) {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (response.status === 410 && syncToken) throw new ExpiredSyncToken();
    if (!response.ok) throw new Error(`Google Контакты: HTTP ${response.status}`);
    const page = await response.json() as Page | null;
    if (!page || typeof page !== 'object'
      || (page.connections !== undefined && (!Array.isArray(page.connections)
        || page.connections.some((contact) => typeof contact?.resourceName !== 'string' || !contact.resourceName)))
      || (page.nextPageToken !== undefined && typeof page.nextPageToken !== 'string')) {
      throw new Error('Google Контакты: неверный формат страницы');
    }
    contacts.push(...(page.connections ?? []));
    if (!page.nextPageToken) {
      if (typeof page.nextSyncToken !== 'string' || !page.nextSyncToken) throw new Error('Google Контакты: нет новой отметки синхронизации');
      return { contacts, syncToken: page.nextSyncToken, full: !syncToken };
    }
    if (seenPages.has(page.nextPageToken)) throw new Error('Google Контакты: страница повторилась');
    seenPages.add(page.nextPageToken);
    url.searchParams.set('pageToken', page.nextPageToken);
  }
}

export async function findCreated(fetch: Fetch, token: string, key: string, marker: string) {
  const page = await readPages(fetch, token, undefined, CONTACT_FIELDS + ',clientData');
  const matches = page.contacts.filter((c) => c.clientData?.some((d) => d.key === key && d.value === marker));
  return matches.length === 1 ? matches[0] : undefined;
}

export async function readContactChanges(fetch: Fetch, accessToken: string, syncToken?: string): Promise<ContactChanges> {
  try {
    return await readPages(fetch, accessToken, syncToken);
  } catch (error) {
    if (!(error instanceof ExpiredSyncToken)) throw error;
    return readPages(fetch, accessToken);
  }
}
