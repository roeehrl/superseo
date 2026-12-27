/**
 * POST /hooks/gmail: Gmail's push notice, which says that something changed in a mailbox. Chapter 14 section 4.1.
 *
 * It says nothing of what changed: `mail.sync` reads that from the stored point on. Google sends a notice again until
 * the answer is from 200 to 299, so everything that another try cannot change ends with 204.
 */
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import { z } from 'zod';
import { createNoticeReader } from '../../../../packages/connectors/src/providers/gmail/notices.ts';
import { asJob } from '../domain/machines/call.ts';
import { refused, sendAnswer } from '../server/operations.ts';
import { definePlugin } from '../wiring/define.ts';

const credentialShape = z.record(z.string(), z.unknown());
/** The parts of the app's credential, which is kept as one text. An app without them takes no notice. */
function partsOf(credential: string | null): Readonly<Record<string, unknown>> {
  try {
    return credentialShape.parse(JSON.parse(credential ?? '{}'));
  } catch {
    return {};
  }
}

export default definePlugin({
  routes: ['provider_notice'],
  servers: ['main'],
  async register(app, api) {
    if (api.server !== 'main') return;
    const { database, clock, ids, log, ports } = api;
    const notices = createNoticeReader({ fetch: api.fetch, clock });
    app.removeAllContentTypeParsers();
    app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, done) =>
      done(null, body),
    );
    const inOrg = <Result>(orgId: string | null, work: Parameters<typeof asJob<Result>>[2]) =>
      asJob(
        { database, clock, ids, jobs: ports.jobs },
        { server: 'main', orgId, jobKind: 'mail.sync' },
        work,
      );

    /** Two organizations may have connected the same mailbox. */
    async function queueSync(address: string): Promise<number> {
      const { rows } = await inOrg(null, ({ trx }) =>
        sql<{ org_id: string; connection_id: string }>`
          select org_id, connection_id from app.connections_by_external('gmail', ${address})`.execute(trx),
      );
      let queued = 0;
      for (const { org_id, connection_id } of rows) {
        await inOrg(org_id, async (call) => {
          const mailboxes = await call.trx
            .selectFrom('mailboxes')
            .select('id')
            .where('org_id', '=', org_id)
            .where('connection_id', '=', connection_id)
            .where('state', 'not in', ['removed', 'reconnect_needed'])
            .execute();
          for (const { id } of mailboxes) {
            await call.enqueue({
              kind: 'mail.sync',
              payload: { mailbox_id: id },
              key: `mail.sync:${id}`,
              queue: `mailbox:${id}`,
            });
            queued += 1;
          }
        });
      }
      return queued;
    }

    app.post('/hooks/gmail', { bodyLimit: 64 * 1024 }, async (request, reply) => {
      const platformApp = await inOrg(null, (call) =>
        ports.secrets.openPlatformApp(call, { provider: 'google' }),
      );
      const read = await notices.read({
        authorization: request.headers.authorization ?? null,
        body: Buffer.isBuffer(request.body) ? request.body : new Uint8Array(),
        app: partsOf(platformApp?.credential ?? null),
      });
      if (read.ok) {
        const { address, notice_id } = read.notice;
        const queued = await queueSync(address);
        // A mailbox that was removed goes on sending notices until its watch runs out.
        if (queued === 0) log.info({ notice_id }, 'A notice of Gmail is about no mailbox here');
        return reply.code(204).send();
      }
      const { reason, message } = read;
      if (reason === 'unsigned') {
        return sendAnswer(reply, refused(refuse.invalid('signature', message))).code(401);
      }
      log.warn({ reason }, message);
      // The same notice would have the same form again. What Google or the platform's team mends is worth a try.
      return reply.code(reason === 'unreadable' ? 204 : 503).send();
    });
  },
});
