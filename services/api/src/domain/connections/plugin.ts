/**
 * `/connect/:provider/return`: a provider sends the person back here after a consent or an installation, which
 * `connection.connect` or `connection.reconnect` started. Chapter 19 section 20, chapter 24 section 8.
 *
 * It is the second half of that operation and has its rules: the person with their own session, never an agent and
 * never from inside "View as". The host lets only the member who started finish, once, and within ten minutes.
 */
import { nearestPath, RefusedError, refuse, screenPath } from '@superseo/api-contract/ops';
import type { ApiCaller, PortCall } from '@superseo/api-contract/ports';
import { mainOperation } from '@superseo/api-contract/registry';
import type { Trx } from '@superseo/db';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { type WrittenEvent, writeEvent } from '../../hub/write.ts';
import { html } from '../../oauth/html.ts';
import { css, pagePolicy } from '../../oauth/style.ts';
import { checkAccess } from '../../pipeline/access.ts';
import { writeAudit } from '../../pipeline/logs.ts';
import { databaseCaller } from '../../pipeline/who.ts';
import { cookieOf, sessionCookie } from '../../server/security.ts';
import { type Api, definePlugin } from '../../wiring/define.ts';
import { nameOf } from './change.ts';
import { refusalOfConnecting, storeConnection } from './connect.ts';
import { providerName } from './record.ts';

const limit = { name: 'returns from a provider', amount: 30, per_ms: 60_000 };

/** A parameter that is there twice could be read one way here and another way at the provider. */
function paramsOf(source: unknown): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [name, value] of Object.entries(source as Record<string, unknown>)) {
    if (typeof value !== 'string') throw refuse.invalid(name, 'The provider gave it twice. Start again.');
    params[name] = value;
  }
  return params;
}

/** The person who came back, when they may connect. */
async function personOf(api: Api, request: FastifyRequest): Promise<Extract<ApiCaller, { kind: 'person' }>> {
  const value = cookieOf(request, sessionCookie('main'));
  if (value === undefined) throw refuse.expired('Sign in first.', { screen: 'SignIn' });
  const caller = await api.identify({ kind: 'session', value });
  checkAccess(mainOperation('connection.connect'), caller, 'main', api.config.appOrigin);
  if (caller.kind !== 'person') throw refuse.never({ text: 'Only a person connects.' });
  return caller;
}

/** Finishes at the provider with no transaction open, and stores the rest in one of the person's own. */
async function finish(
  api: Api,
  caller: Extract<ApiCaller, { kind: 'person' }>,
  provider: string,
  params: Readonly<Record<string, string>>,
): Promise<string> {
  const { orgId } = caller;
  const { state } = params;
  if (orgId === null) throw refuse.notFound('organization');
  if (state === undefined) throw refuse.invalid('state', 'The provider sent nothing to know the consent by.');
  const { connectors, jobs, machines } = api.ports;
  const made = await connectors.host.connect
    .finish(orgId, {
      state,
      params,
      redirect_uri: connectors.returnAddress(provider),
      membership_id: caller.membershipId,
    })
    .catch((error: unknown) => {
      throw refusalOfConnecting(error);
    });
  return api.database.transaction(databaseCaller(caller, orgId), async (trx) => {
    const id = made.connection_id;
    if (id === null) throw new Error('A consent that belongs to no connection');
    const read = () =>
      trx
        .selectFrom('connections')
        .select(['state', 'label', 'provider'])
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .executeTakeFirstOrThrow();
    const before = await read();
    const entry = mainOperation(
      before.state === 'connecting' ? 'connection.connect' : 'connection.reconnect',
    );
    let written = 0;
    const write = (event: WrittenEvent) => {
      written += 1;
      return writeEvent({ trx, caller, operation: entry.name, orgId, jobs }, event);
    };
    const port: PortCall<Trx> = {
      trx,
      caller,
      operation: entry.name,
      orgId,
      clock: api.clock,
      ids: api.ids,
      emit: write,
      enqueue: (job) =>
        jobs.add(trx, {
          kind: job.kind,
          payload: { ...job.payload, org_id: orgId },
          run_at: job.run_at ?? null,
          key: job.key ?? null,
          queue: job.queue ?? null,
        }),
    };
    await storeConnection(
      {
        port,
        trx,
        orgId,
        ids: api.ids,
        who: { membership_id: caller.membershipId },
        transition: (change) => machines.transition(port, change),
        created: (record) => machines.created(port, record),
      },
      connectors.host.connect,
      made,
    );
    // A change with no event of its own is named after its operation, as one of the pipeline is.
    if (written === 0) await write({ name: entry.name, record: { kind: 'connection', id } });
    await writeAudit(trx, {
      entry,
      caller,
      orgId,
      outcome: 'ok',
      record: { kind: 'connection', id, name: nameOf(await read()) },
      details: { provider, step: 'returned' },
    });
    return id;
  });
}

/** What a person reads when nothing was connected. It runs no script and repeats no parameter. */
const refusedPage = (provider: string, why: string, back: string): string =>
  html`<!DOCTYPE html>
<html lang="en" data-theme="day">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Nothing was connected · SuperSEO</title>
<style>${{ markup: css }}</style>
</head>
<body>
<header><span class="wordmark">Super<b>SEO</b></span></header>
<main class="narrow"><section class="card"><div class="card-h"><h2>${provider} was not connected</h2></div><div class="card-b col"><p>${why}</p><p><a href="${back}">Back to Connections</a></p></div></section></main>
</body>
</html>`.markup;

export default definePlugin({
  routes: ['connection_return'],
  async register(app, api) {
    const { appOrigin } = api.config;
    const pathIn = (path: string | undefined) => new URL(path ?? '/', appOrigin).href;

    app.get<{ Params: { provider: string } }>('/connect/:provider/return', async (request, reply) => {
      const { provider } = request.params;
      const sendRefusal = (error: RefusedError): FastifyReply => {
        const { reason, next } = error.refusal;
        request.log.warn({ provider, reason, text: next?.text }, 'connection_return_refused');
        return reply
          .code(reason === 'limit' ? 429 : reason === 'role' || reason === 'never' ? 403 : 400)
          .type('text/html; charset=utf-8')
          .header('content-security-policy', pagePolicy(null))
          .send(
            refusedPage(
              providerName(provider),
              next?.text ?? 'Start again from Connections.',
              pathIn(screenPath('main', 'Connections')),
            ),
          );
      };
      try {
        const taken = await api.ports.rates.take(limit, request.ip);
        if (!taken.ok) throw refuse.limit('Too many tries. Wait a minute, and start again.');
        const caller = await personOf(api, request);
        const connection = await finish(api, caller, provider, paramsOf(request.query));
        return reply.redirect(pathIn(screenPath('main', 'Connections', { connection })), 303);
      } catch (error) {
        if (!(error instanceof RefusedError)) throw error;
        // Whoever has no session signs in. The answer of the provider is not carried along: it is a secret.
        if (error.refusal.reason === 'expired' && error.refusal.next?.screen === 'SignIn') {
          return reply.redirect(pathIn(nearestPath('main', 'SignIn')), 303);
        }
        return sendRefusal(error);
      }
    });
  },
});
