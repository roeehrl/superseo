/**
 * Gmail: the mailbox kept for outreach. Chapter 04 section 6, chapter 14 sections 4 to 8.
 *
 *   ./connect.ts    the consent, and which scopes are asked for
 *   ./reads.ts      what is new, our threads, the mails that answer ours, the push watch
 *   ./code.ts       the fixed rule for a sign-in code
 *   ./writes.ts     sending, and labels
 *   ./notices.ts    Gmail's push notice, for the address that receives it
 *   ./reports.ts    delivery and feedback reports
 */
import { type CapabilityState, defineConnector } from '../../core/adapter.ts';
import { googleApp, googleDay } from '../google/app.ts';
import { fullMailScope, hosts, provider, readGmailError } from './client.ts';
import { signInCode } from './code.ts';
import { authorize, connect, readProfile, renew, resourceOf, scope } from './connect.ts';
import { mailReads } from './reads.ts';
import { mailWrites, sent } from './writes.ts';

export { sendingLimit } from './client.ts';
export { createNoticeReader, type MailNotice, type NoticeReader, type ReadMailNotice } from './notices.ts';

const connector = defineConnector({
  provider,
  hosts,
  app: 'google',
  platform_app: googleApp,
  app_quotas: [googleDay('Gmail')],
  connect,
  authorize,
  renew,
  readError: readGmailError,
  public_fields: [
    'push_topic',
    'push_audience',
    'push_account',
    'client_email',
    'private_key_id',
    'subject',
    'client_id',
  ],
  capabilities: ['mail.read', 'mail.send', 'mail.labels'],
  // Google counts units: 6,000 a minute for a mailbox and 1,200,000 for the app. The dearest calls that are
  // made here, a send and a watch, are 100 of them.
  limits: [
    { name: 'mailbox', scope: 'connection', amount: 50, per_ms: 60_000, burst: 10 },
    { name: 'app', scope: 'app', amount: 10_000, per_ms: 60_000 },
  ],

  async check(context) {
    const { address } = await readProfile(context);
    const scopes = context.connection?.scopes ?? [];
    const works: CapabilityState = { state: 'works' };
    return {
      // Whether it may send is only proved by a mail, so what was granted says it. Labels that nobody turned
      // on are not a part that fails.
      capabilities: {
        'mail.read': works,
        ...(scopes.includes(scope.send) || scopes.includes(fullMailScope) ? { 'mail.send': works } : {}),
        ...(scopes.includes(scope.change) || scopes.includes(fullMailScope) ? { 'mail.labels': works } : {}),
      },
      quota_used: null,
      resources: [resourceOf(address)],
    };
  },

  reads: { ...mailReads, sent, sign_in_code: signInCode },
  writes: mailWrites,
});
export default connector;
