/**
 * POST /hooks/reddit_alert_service: a match that the alert service sends. Chapter 13 section 4.1.
 *
 * The service signs nothing. Its address names the connection and holds a token that only that connection's secret
 * makes, so the query of the address is a secret: nothing here writes it to a log, and no answer repeats it. The
 * match is held against what each product listens for on Reddit, as a match of the feed is, and what is new is stored
 * and scored. A delivery that fails is sent again up to three times under the same id.
 */
import { createHash } from 'node:crypto';
import { refuse } from '@superseo/api-contract/ops';
import type { PortCall, RateLimit } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import type { Match } from '../../../../packages/connectors/src/providers/reddit_alert_service/matches.ts';
import {
  noticeToken,
  readNotice,
} from '../../../../packages/connectors/src/providers/reddit_alert_service/notices.ts';
import { networkOf } from '../auth/network.ts';
import { asJob } from '../domain/machines/call.ts';
import { placesOf } from '../domain/venues/override.ts';
import { sourceOf } from '../domain/venues/sources.ts';
import { refused, sendAnswer } from '../server/operations.ts';
import { definePlugin } from '../wiring/define.ts';
import { keepFound } from './found.ts';

const provider = 'reddit_alert_service';
/** One post of Reddit is at most 40,000 characters. */
const bodyMost = 1024 * 1024;
const rememberedSeconds = 7 * 24 * 3600;
const conversationsPerNoticeMost = 5;
const dummyCredential = { notice_secret: 'dummy-constant-not-a-secret' } as const;
const ipRateLimit: RateLimit = { name: 'hooks.reddit_alert_service.ip', amount: 60, per_ms: 60_000 };
const connectionRateLimit: RateLimit = {
  name: 'hooks.reddit_alert_service.connection',
  amount: 30,
  per_ms: 60_000,
};
const provisionalVenueDailyLimit: RateLimit = {
  name: 'hooks.reddit_alert_service.new_venues',
  amount: 10,
  per_ms: 24 * 3_600_000,
};

const addressShape = z.object({ connection: z.uuid(), token: z.string().min(1).max(200) });
const secretShape = z.object({
  credential: z.looseObject({ notice_secret: z.string().min(1) }),
});

/** The credential of a connection. Null: it has none that can take a notice. */
async function credentialOf(
  call: PortCall<Trx>,
  secrets: {
    open(
      call: PortCall<Trx>,
      at: { table: 'connection_secrets'; id: string },
      sealed: Uint8Array,
    ): Promise<Buffer>;
  },
  connectionId: string,
) {
  const row = await call.trx
    .selectFrom('connection_secrets')
    .select(['id', 'ciphertext'])
    .where('org_id', '=', call.orgId)
    .where('connection_id', '=', connectionId)
    .where('slot', '=', 'read')
    .where('membership_id', 'is', null)
    .executeTakeFirst();
  if (row === undefined) return null;
  const opened = await secrets.open(call, { table: 'connection_secrets', id: row.id }, row.ciphertext);
  const read = secretShape.safeParse(JSON.parse(opened.toString('utf8')));
  opened.fill(0);
  return read.success ? (read.data.credential as Record<string, string>) : null;
}

const plain = (words: string): string => words.trim().replace(/^"|"$/g, '').toLowerCase();

/** Stores the match for each product that listens for it. Answers how many conversations are new. */
async function take(
  call: PortCall<Trx>,
  match: Match,
  allowNewCommunity: () => Promise<boolean>,
): Promise<number> {
  const { trx, orgId } = call;
  const source = sourceOf({ network: 'reddit' });
  if (source === undefined) throw new Error('Reddit has no source');
  const queries = await trx
    .selectFrom('listening_queries as q')
    .innerJoin('products as p', (join) =>
      join.onRef('p.org_id', '=', 'q.org_id').onRef('p.id', '=', 'q.product_id'),
    )
    .select(['q.id', 'q.product_id', 'q.venue_id', 'q.query', 'q.language'])
    .where('q.org_id', '=', orgId)
    .where('q.network', '=', 'reddit')
    .where('q.state', '=', 'active')
    .where('p.state', '!=', 'archived')
    .where('p.paused', '=', false)
    .orderBy('q.created_at')
    .orderBy('q.id')
    .execute();
  let stored = 0;
  for (const { id, product_id, venue_id, query, language } of queries) {
    const entry = await trx.selectFrom('venues').selectAll().where('id', '=', venue_id).executeTakeFirst();
    if (entry === undefined) continue;
    const [held] = await placesOf({ trx, orgId: orgId ?? '' }, [entry]);
    // Where a person reads the place, or nobody does, an alert is not listened to either.
    if (held === undefined || held.is_paused || !['api', 'browser'].includes(held.routes.listen_route))
      continue;
    const asked = { community: entry.community, query, since: null, language, limit: 1 };
    // The service sends a part of a long post. Its own keyword says what stands in the rest.
    const words = match.keyword !== null && plain(match.keyword) === plain(query) ? '' : query;
    const fits = await source.search(async () => ({ posts: [match] }), { ...asked, query: words });
    if (fits === null || fits.length === 0) continue;
    const { author } = match;
    const mayCreate = entry.community === null ? await allowNewCommunity() : false;
    const kept = await keepFound(
      call,
      { id, product_id, language, entry },
      [
        {
          url: match.url,
          title: match.title ?? '',
          text: match.text,
          author: author === null ? [] : [author.handle, author.name].filter((name) => name != null),
          posted_at: match.posted_at === null ? null : new Date(match.posted_at),
          language: null,
          is_closed: false,
        },
      ],
      { maxNewCommunities: mayCreate ? 1 : 0 },
    );
    for (const opportunity_id of kept) {
      if (stored >= conversationsPerNoticeMost) break;
      await call.enqueue({
        kind: 'listen.conversation',
        payload: { opportunity_id },
        key: `listen.conversation:${opportunity_id}`,
      });
      stored += 1;
    }
  }
  return stored;
}

export default definePlugin({
  routes: ['provider_notice'],
  servers: ['main'],
  async register(app, api) {
    if (api.server !== 'main') return;
    const { database, clock, ids, log, ports, redis } = api;
    app.removeAllContentTypeParsers();
    // The token is looked at before anything reads the body, whatever the service says that it is.
    app.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));
    const inOrg = <Result>(orgId: string | null, work: Parameters<typeof asJob<Result>>[2]) =>
      asJob(
        { database, clock, ids, jobs: ports.jobs },
        { server: 'main', orgId, jobKind: 'listen.search' },
        work,
      );
    const markOf = (connectionId: string, deliveryId: string) => {
      const digest = createHash('sha256').update(deliveryId).digest('hex');
      return `hooks:${provider}:${connectionId}:${digest}`;
    };

    /** Without Redis a match that came twice is read twice, and the second reading stores nothing. */
    async function isRepeated(mark: string): Promise<boolean> {
      try {
        return (await redis.exists(mark)) === 1;
      } catch (error) {
        log.warn({ err: error }, 'It is not known whether a match came before');
        return false;
      }
    }
    async function remember(mark: string): Promise<void> {
      try {
        await redis.set(mark, '1', 'EX', rememberedSeconds);
      } catch (error) {
        log.warn({ err: error }, 'A match could not be remembered');
      }
    }

    /** The address names no organization. Those that are connected to the service are few, and one of them is it. */
    const connectionOf = (id: string) =>
      inOrg(null, async ({ trx }) => {
        const { rows } = await sql<{ org_id: string; connection_id: string; state: string }>`
          select org_id, connection_id, state from app.connections_by_external(${provider}, 'f5bot')
          where connection_id = ${id}`.execute(trx);
        return rows[0] ?? null;
      });

    app.post(`/hooks/${provider}`, { bodyLimit: bodyMost }, async (request, reply) => {
      const unsigned = () =>
        sendAnswer(
          reply,
          refused(refuse.invalid('signature', 'The call does not hold the secret of a connection')),
        ).code(401);
      const ipTaken = await ports.rates.take(ipRateLimit, networkOf(request.ip));
      if (!ipTaken.ok) {
        return sendAnswer(
          reply,
          refused(refuse.limit('Too many calls from this address. Try again later.', ipTaken.retry_at)),
        ).code(429);
      }
      const address = addressShape.safeParse(request.query);
      if (!address.success) return unsigned();
      const { connection: connection_id, token } = address.data;
      const found = await connectionOf(connection_id);
      const credential =
        found === null
          ? null
          : await inOrg(found.org_id, (call) => credentialOf(call, ports.secrets, connection_id));
      if (found === null || credential === null) {
        // Equalize HMAC work when the connection UUID does not exist or has no secret.
        noticeToken(dummyCredential, connection_id);
        return unsigned();
      }
      const body = Buffer.isBuffer(request.body) ? request.body : new Uint8Array();
      const read = readNotice({ body, token, credential, connection_id });
      if (!read.ok) {
        if (read.why === 'unsigned') return unsigned();
        log.warn({ connection_id }, read.message);
        // The same notice would have the same form again.
        return reply.code(204).send();
      }
      const connTaken = await ports.rates.take(connectionRateLimit, connection_id);
      if (!connTaken.ok) {
        return sendAnswer(
          reply,
          refused(refuse.limit('Too many matches for this connection. Try again later.', connTaken.retry_at)),
        ).code(429);
      }
      const { delivery_id, match } = read;
      const mark = markOf(connection_id, delivery_id);
      const isOpen = found.state === 'healthy' || found.state === 'degraded';
      if (match === null || !isOpen || (await isRepeated(mark))) return reply.code(204).send();
      const allowNewCommunity = async () =>
        (await ports.rates.take(provisionalVenueDailyLimit, connection_id)).ok;
      const stored = await inOrg(found.org_id, (call) => take(call, match, allowNewCommunity));
      // Only once it is stored: one that failed here comes again.
      await remember(mark);
      const deliveryHash = createHash('sha256').update(delivery_id).digest('hex').slice(0, 16);
      log.info({ connection_id, delivery_hash: deliveryHash, stored }, 'A match of the alert service');
      return reply.code(204).send();
    });
  },
});
