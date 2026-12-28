/**
 * What the tools of the connector reach on this server, for one caller. Every operation goes through the one
 * pipeline, and every event comes from the one hub, both as this caller. Nothing is kept between two
 * requests, so any process can answer the next call.
 */
import { codingAgentRates } from '@superseo/api-contract/manifest/guardrails';
import { refuse } from '@superseo/api-contract/ops';
import type { PersonAgentCaller, RateLimit } from '@superseo/api-contract/ports';
import { mainOperation } from '@superseo/api-contract/registry';
import type { Trx } from '@superseo/db';
import { type FileFound, type HubReads, type McpHost, showingLevels } from '@superseo/mcp';
import { platformFile } from '../files/index.ts';
import { hold } from '../hub/held.ts';
import { hubOf, newestNumber, readEvents, readerOf } from '../hub/index.ts';
import { writeAdminAccess } from '../pipeline/logs.ts';
import { cutAnswer } from '../pipeline/size.ts';
import { callerKey, databaseCaller } from '../pipeline/who.ts';
import type { Api } from '../wiring/define.ts';
import { fetchOwnFile } from './own-file.ts';

/**
 * Chapter 24 section 14, for the calls themselves: a held call and a call that ends in the tool take no
 * place among the operations. The operations of a tool are counted by the pipeline.
 */
const toolCalls: RateLimit = {
  name: 'tool calls by one agent login',
  amount: codingAgentRates.calls_per_minute,
  per_ms: 60_000,
  burst: codingAgentRates.burst,
};

export function hostFor(api: Api, caller: PersonAgentCaller): McpHost {
  const { server, config, database, clock, ids, ports, pipeline, log } = api;
  const isAdmin = server === 'admin';
  const ownRows = databaseCaller(caller, caller.orgId);

  return {
    server,
    level: caller.level,
    origin: config.appOrigin,
    clock,
    ids,
    cut: cutAnswer,
    async takeCall() {
      const taken = await ports.rates.take(toolCalls, callerKey(caller));
      if (!taken.ok) {
        throw refuse.limit(
          `Over the limit of ${toolCalls.amount} ${toolCalls.name} a minute. Try again after the time given.`,
          taken.retry_at,
        );
      }
    },
    call: (request) => pipeline.call({ ...request, caller }),
    logTool: (row) => pipeline.logTool(caller, row),
    fault: (error, tool) => log.error({ error, tool }, 'A tool of the connector failed'),
    async showing() {
      try {
        const row = await database.transaction(
          ownRows,
          (trx) =>
            trx
              .selectFrom('gui_prefs')
              .select('showing_level')
              .where('identity_id', '=', caller.identityId)
              .where('app', '=', isAdmin ? 'admin' : 'app')
              .executeTakeFirst(),
          { readOnly: true },
        );
        // A person who never chose has the level that the table gives a new row.
        return showingLevels.find((level) => level === (row?.showing_level ?? 'checkpoints'));
      } catch (error) {
        log.warn({ error }, 'The showing level could not be read');
        return undefined;
      }
    },
    hub: hubFor(api, caller),
    fetchFile: (link, mostBytes) => fetchOwnFile(api, link, mostBytes),
    ...(isAdmin ? { platformFile: (id: string) => platformFileFor(api, caller, id) } : {}),
  };
}

function hubFor(api: Api, caller: PersonAgentCaller): HubReads {
  const hub = hubOf(api);
  return {
    async watch(orgId, request) {
      if (orgId === null) return hub.watch(caller, request);
      if (api.server === 'main') throw new Error('A tool of the main server names no organization');
      await openCustomer(api, caller, orgId);
      return watchCustomer(api, caller, orgId, request);
    },
    follow: (request) => hub.follow(caller, request),
  };
}

/** A customer's events are read like an operation that names the customer: in scope, and on their log. */
async function openCustomer(api: Api, caller: PersonAgentCaller, orgId: string): Promise<void> {
  if (caller.scopeOrgIds !== null && !caller.scopeOrgIds.includes(orgId)) {
    throw refuse.notFound('organization');
  }
  await api.database.transaction(databaseCaller(caller, orgId), async (trx) => {
    const found = await trx
      .selectFrom('organizations')
      .select('id')
      .where('id', '=', orgId)
      .executeTakeFirst();
    if (found === undefined) throw refuse.notFound('organization');
    await writeAdminAccess(trx, {
      // The same events as this line of the main server gives, and the customer reads its name in their log.
      entry: mainOperation('event.list'),
      caller,
      orgId,
      record: { kind: 'organization', id: orgId, name: 'Events' },
      reason: undefined,
    });
  });
}

/** How often a held watch of a customer looks for new events. */
const lookMs = 5_000;

/**
 * A login of the platform's team belongs to no customer, so its own state cannot be read in a transaction of
 * one. Each look therefore reads twice: the login as the platform, and then the events as the customer's.
 */
function watchCustomer(
  api: Api,
  caller: PersonAgentCaller,
  orgId: string,
  { after, forMs, signal, ...query }: Parameters<HubReads['watch']>[1],
): ReturnType<HubReads['watch']> {
  const { clock, database } = api;
  const hub = hubOf(api);
  const reader = readerOf({ ...caller, orgId });
  const look = <Result>(read: (trx: Trx) => Promise<Result>) =>
    database.transaction(databaseCaller(caller, orgId), read, { readOnly: true });
  return hold(api, 'watch', caller, forMs, async () => {
    const ends = clock.now().getTime() + forMs;
    let cursor = after ?? (await look((trx) => newestNumber(trx, orgId)));
    for (;;) {
      await hub.newest(caller);
      const page = await look((trx) => readEvents(trx, reader, clock.now(), { ...query, after: cursor }));
      cursor = page.cursor;
      const left = ends - clock.now().getTime();
      if (page.missed || page.events.length > 0 || left <= 0) return page;
      // An aborted wait throws, and with it ends the call that nobody reads any more.
      if (!page.more) await clock.wait(Math.min(left, lookMs), signal);
    }
  });
}

/** The link is that of the download route, which checks the token or the session again and gives a stranger nothing. */
async function platformFileFor(api: Api, caller: PersonAgentCaller, id: string): Promise<FileFound | null> {
  const file = await platformFile(api, caller, id);
  if (file === null) return null;
  const { name, content_type, size_bytes, state } = file;
  const link = state === 'ready' ? `${api.config.apiOrigin}/v1/files/${file.id}` : null;
  return { name, content_type, size_bytes, state, link };
}
