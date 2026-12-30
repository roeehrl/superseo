/**
 * What Gmail answers, written from its documentation with values that were made up: nobody could record a
 * real mailbox yet. Tokens are hidden, as in every recording.
 */
import type { Recording } from '../src/core/recording.ts';
import { codeForTokens, hidden, renewal, written } from './google_search_console.recordings.ts';

export { codeForTokens, hidden, renewal };

export const recorded = written(
  'gmail',
  'https://developers.google.com/workspace/gmail/api/reference/rest and its discovery document of 2026-12-14',
);

type Call = Parameters<typeof recorded>[1];

export const api = 'https://gmail.googleapis.com/gmail/v1/users/me';
export const address = 'omar@example.com';
const base = 'https://www.googleapis.com/auth/';
export const scopes = [`${base}gmail.readonly`, `${base}gmail.send`];
export const change = `${base}gmail.modify`;

const asked = (path: string, query: Record<string, string | string[]> = {}) => {
  const url = new URL(`${api}${path}`);
  for (const [name, value] of Object.entries(query)) {
    for (const item of [value].flat()) url.searchParams.append(name, item);
  }
  return url.href;
};
export const get = (path: string, query: Record<string, string | string[]>, json: unknown, status?: number) =>
  ['GET', asked(path, query), null, json, status] as Call;
export const post = (path: string, body: unknown, json: unknown, status?: number, query = {}) =>
  ['POST', asked(path, query), body, json, status] as Call;

export const profile = get(
  '/profile',
  {},
  { emailAddress: address, messagesTotal: 812, threadsTotal: 544, historyId: '9007199254740993001' },
);

export const base64 = (text: string) => Buffer.from(text).toString('base64url');
export const headers = (given: Record<string, string>) =>
  Object.entries(given).map(([name, value]) => ({ name, value }));

/** The headers that are named, of one mail. */
export const some = (
  id: string,
  names: string[],
  given: Record<string, string>,
  more = {},
  status?: number,
) =>
  get(
    `/messages/${id}`,
    {
      format: 'metadata',
      metadataHeaders: names,
      fields: 'id,threadId,labelIds,internalDate,payload/headers',
    },
    {
      id,
      threadId: '18f0a1',
      labelIds: ['INBOX'],
      internalDate: String(Date.parse('2027-01-12T08:59:30Z')),
      payload: { headers: headers(given) },
      ...more,
    },
    status,
  );
export const three = ['In-Reply-To', 'References', 'Auto-Submitted'];

export const full = (id: string, payload: unknown, more = {}) =>
  get(
    `/messages/${id}`,
    { format: 'full', fields: 'id,threadId,labelIds,internalDate,payload' },
    {
      id,
      threadId: '18f0a1',
      labelIds: ['INBOX', 'UNREAD'],
      internalDate: String(Date.parse('2027-01-12T08:59:30Z')),
      payload,
      ...more,
    },
  );
export const plain = (given: Record<string, string>, text: string) => ({
  partId: '',
  mimeType: 'text/plain',
  filename: '',
  headers: headers(given),
  body: { size: Buffer.byteLength(text), data: base64(text) },
});

export const history = (query: Record<string, string>, json: unknown, status?: number) =>
  get(
    '/history',
    { startHistoryId: '100', historyTypes: 'messageAdded', maxResults: '500', ...query },
    json,
    status,
  );
export const added = (at: string, id: string, labelIds: string[], threadId = '18f0a1') => ({
  id: at,
  messages: [{ id, threadId }],
  messagesAdded: [{ message: { id, threadId, labelIds } }],
});

export const refused = (code: number, message: string, reason: string, domain = 'usageLimits') => ({
  error: { code, message, errors: [{ message, domain, reason }] },
});

export type { Recording };
