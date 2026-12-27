/** POST /hooks/resend: the mail service's reports, written on the delivery they are about. 25 section 4. */
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import { keepNotice } from '../../domain/controls/provider-notice.ts';
import { busOf, channels } from '../../hub/bus.ts';
import { refused, sendAnswer } from '../../server/operations.ts';
import { definePlugin } from '../../wiring/define.ts';
import { isSigned, type MailReport, readReport } from './report.ts';

interface FoundDelivery {
  org_id: string;
  delivery_id: string;
  due_at: Date;
}

/** For so long a notice's report may come before the notifier has stored the id of its message. */
const waitsForRowMs = 60 * 60_000;

export default definePlugin({
  routes: ['provider_notice'],
  servers: ['main'],
  async register(app, api) {
    if (api.server !== 'main') return;
    const secret = api.config.secret('MAIL_REPORT_SECRET_FILE');
    // The signature is over the bytes, so nothing may read and write the body again before the check.
    app.removeAllContentTypeParsers();
    app.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) =>
      done(null, body),
    );

    /** A mail that the platform sent and the service or the reader's provider would not have: 27 section 18. */
    async function tellPlatform(report: MailReport, orgId: string | null): Promise<void> {
      const { failure, message_id, at } = report;
      if (failure === null || failure === 'soft_bounce') return;
      await api.database.transaction({ kind: 'job', app: 'app' }, (trx) =>
        keepNotice(trx, {
          provider: 'resend',
          kind: failure,
          at,
          ref: `${message_id}:${failure}`,
          org_id: orgId,
        }),
      );
    }

    async function keep(report: MailReport): Promise<boolean> {
      const found = await api.database.transaction(
        { kind: 'job', app: 'app' },
        async (trx) =>
          (await sql<FoundDelivery>`select * from app.delivery_by_message(${report.message_id})`.execute(trx))
            .rows[0],
        { readOnly: true },
      );
      if (found === undefined) return false;
      await api.database.transaction({ kind: 'job', app: 'app', orgId: found.org_id }, (trx) =>
        sql`select app.mark_delivery(${found.delivery_id}, ${found.due_at},
          was_sent_at => ${report.failure === null ? report.at : null},
          why_failed => ${report.failure})`.execute(trx),
      );
      await tellPlatform(report, found.org_id);
      return true;
    }

    const announceReported = (messageId: string) => {
      busOf(api.redis)
        .publish(channels.mailReported(), messageId)
        .catch(() => {});
    };

    app.post('/hooks/resend', { bodyLimit: 256 * 1024 }, async (request, reply) => {
      const header = (name: string) => {
        const value = request.headers[name];
        return typeof value === 'string' ? value : undefined;
      };
      const body = typeof request.body === 'string' ? request.body : '';
      const signed = isSigned(
        {
          id: header('svix-id'),
          timestamp: header('svix-timestamp'),
          signature: header('svix-signature'),
          body,
        },
        secret,
        api.clock.now(),
      );
      if (!signed) {
        return sendAnswer(reply, refused(refuse.invalid('signature', 'This report is not signed.'))).code(
          401,
        );
      }
      let report: MailReport | undefined;
      try {
        report = readReport(body);
      } catch {
        return sendAnswer(reply, refused(refuse.invalid('body', 'This is not a report of a mail.')));
      }
      if (report === undefined) return reply.code(204).send();
      if (await keep(report)) {
        announceReported(report.message_id);
        return reply.code(204).send();
      }
      if (report.kind === 'notice') {
        // A code other than 2xx makes the service send the report again.
        const early = api.clock.now().getTime() - report.at.getTime() < waitsForRowMs;
        api.log.warn({ message_id: report.message_id, early }, 'A mail report is about no delivery');
        if (early) return reply.code(503).send();
        await tellPlatform(report, null);
        announceReported(report.message_id);
        return reply.code(204).send();
      }
      // A sign-in link and an invitation have no delivery row: the person asks again, or the admin does.
      await tellPlatform(report, null);
      announceReported(report.message_id);
      if (report.failure !== null) {
        api.log.warn(
          { message_id: report.message_id, mail: report.kind, failure: report.failure },
          'A mail did not arrive',
        );
      }
      return reply.code(204).send();
    });
  },
});
