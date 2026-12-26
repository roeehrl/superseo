/**
 * The programs that ask to sign in. Chapter 24 section 5: a client is known by the address of its metadata
 * document, or it registers itself. A client that registered itself is "not verified": its name is only
 * what it says of itself. The name in a document is vouched for by whoever holds the document's address.
 */
import type { Server } from '@superseo/api-contract/ops';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import { type Database, type JsonObject, json, type McpClients } from '@superseo/db';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import { isReturnAddress } from './addresses.ts';
import { isDocumentAddress, type ReadDocument } from './document.ts';
import { OauthError } from './error.ts';
import { newValue } from './values.ts';

export type Client = Selectable<McpClients>;

const minute = 60_000;
/** How long a document is kept: what its answer says, between these two. */
const shortest = 5 * minute;
const longest = 24 * 60 * minute;

/** Control characters and marks that turn the direction of text could make one name look like another. */
const cleanName = (value: string): string =>
  value
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);

const redirectsSchema = z.array(z.string().refine(isReturnAddress)).min(1).max(20);

const describedSchema = z.object({
  redirect_uris: redirectsSchema,
  client_uri: z.string().max(2000).optional(),
  software_id: z.string().max(200).optional(),
  software_version: z.string().max(200).optional(),
});

const documentSchema = describedSchema.extend({
  client_id: z.string(),
  client_name: z.string().transform(cleanName).pipe(z.string().min(1)),
  /** A client that would prove itself by a key or a secret is not one this server can check. */
  token_endpoint_auth_method: z.literal('none').default('none'),
  client_secret: z.undefined().optional(),
});

const registrationSchema = describedSchema.extend({
  client_name: z.string().transform(cleanName).default(''),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
});

function keptFor(cacheControl: string): number {
  if (/\bno-(?:store|cache)\b/i.test(cacheControl)) return 0;
  const seconds = Number(/\bmax-age=(\d+)/i.exec(cacheControl)?.[1] ?? 0);
  return Math.min(Math.max(seconds * 1000, shortest), longest);
}

export interface Clients {
  /** The client of a sign-in that starts. Throws an `OauthError` for one that is unknown or whose document is wrong. */
  forRequest(clientId: string): Promise<Client>;
  /** A client as it is kept, for the token endpoint. */
  known(clientId: string): Promise<Client | undefined>;
  byKey(id: string): Promise<Client | undefined>;
  register(body: unknown): Promise<Readonly<Record<string, unknown>>>;
}

export function createClients(options: {
  server: Server;
  database: Database;
  clock: Clock;
  ids: IdSource;
  readDocument: ReadDocument;
}): Clients {
  const { server, database, clock, ids, readDocument } = options;
  const as = { kind: 'person_agent', app: server === 'main' ? 'app' : 'admin' } as const;

  const known = (clientId: string) =>
    database.transaction(
      as,
      (trx) =>
        trx
          .selectFrom('mcp_clients')
          .selectAll()
          .where('server', '=', server)
          .where('client_id', '=', clientId)
          .executeTakeFirst(),
      { readOnly: true },
    );

  async function fromDocument(clientId: string): Promise<Client> {
    const kept = await known(clientId);
    const now = clock.now();
    const good = (kept?.metadata as { kept_until?: string } | undefined)?.kept_until;
    if (kept !== undefined && good !== undefined && new Date(good) > now) return kept;

    const wrong = (text: string) => new OauthError('invalid_client', text);
    const read = await readDocument(clientId).catch(() => {
      throw wrong('The metadata document of this client cannot be read.');
    });
    if (read.status !== 200) throw wrong(`The metadata document of this client answers ${read.status}.`);
    let said: unknown;
    try {
      said = JSON.parse(read.body);
    } catch {
      throw wrong('The metadata document of this client is not JSON.');
    }
    const parsed = documentSchema.safeParse(said);
    if (!parsed.success) {
      const at = parsed.error.issues[0]?.path.join('.') ?? '';
      throw wrong(`The metadata document of this client is wrong at ${at === '' ? 'its top' : at}.`);
    }
    const { client_id, client_name, redirect_uris, client_secret: _none, ...more } = parsed.data;
    if (client_id !== clientId) throw wrong('The metadata document names another client.');
    const values = {
      name: client_name,
      redirect_uris,
      is_verified: true,
      metadata: json({
        ...more,
        kept_until: new Date(now.getTime() + keptFor(read.cacheControl)).toISOString(),
      } as JsonObject),
      metadata_read_at: now,
    };
    return database.transaction(as, (trx) =>
      trx
        .insertInto('mcp_clients')
        .values({
          id: ids.next(),
          server,
          client_id: clientId,
          registered_by: 'metadata_document',
          ...values,
        })
        .onConflict((conflict) => conflict.columns(['server', 'client_id']).doUpdateSet(values))
        .returningAll()
        .executeTakeFirstOrThrow(),
    );
  }

  return {
    known,
    byKey: (id) =>
      database.transaction(
        as,
        (trx) =>
          trx
            .selectFrom('mcp_clients')
            .selectAll()
            .where('server', '=', server)
            .where('id', '=', id)
            .executeTakeFirst(),
        { readOnly: true },
      ),
    async forRequest(clientId) {
      if (isDocumentAddress(clientId)) return fromDocument(clientId);
      const client = await known(clientId);
      if (client === undefined || client.registered_by !== 'dynamic') {
        throw new OauthError('invalid_client', 'This server does not know this client.');
      }
      return client;
    },
    async register(body) {
      const parsed = registrationSchema.safeParse(body);
      if (!parsed.success) {
        const at = String(parsed.error.issues[0]?.path[0] ?? '');
        throw at === 'redirect_uris'
          ? new OauthError(
              'invalid_redirect_uri',
              'redirect_uris: 1 to 20 addresses, each with https, or with http on localhost, 127.0.0.1 or [::1].',
            )
          : new OauthError('invalid_client_metadata', `${at === '' ? 'The body' : at} is wrong.`);
      }
      const { client_name, redirect_uris, ...more } = parsed.data;
      const grants = more.grant_types ?? ['authorization_code', 'refresh_token'];
      if (!grants.includes('authorization_code')) {
        throw new OauthError(
          'invalid_client_metadata',
          'grant_types: this server gives authorization codes.',
        );
      }
      const now = clock.now();
      const clientId = newValue(server, 'client');
      await database.transaction(as, (trx) =>
        trx
          .insertInto('mcp_clients')
          .values({
            id: ids.next(),
            server,
            client_id: clientId,
            registered_by: 'dynamic',
            name: client_name,
            redirect_uris,
            is_verified: false,
            metadata: json(more as JsonObject),
          })
          .execute(),
      );
      // What is answered is what holds, whatever was asked for (RFC 7591 section 3.2.1).
      return {
        client_id: clientId,
        client_id_issued_at: Math.floor(now.getTime() / 1000),
        client_name,
        redirect_uris,
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        ...(more.client_uri === undefined ? {} : { client_uri: more.client_uri }),
      };
    },
  };
}
