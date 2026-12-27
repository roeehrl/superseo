/**
 * The opt-out host of a mailbox. Chapter 14 section 7: "A subdomain of the mailbox's own domain that points at the
 * platform, so the link looks like the sender. Until that record is set, the platform's own host."
 *
 * The person adds one DNS record, which `outreach.mailbox_get` names. The edge takes a certificate for such a name
 * once `/edge/host` says that it is one of ours (`../edge/plugin.ts`). The nightly check of the mailbox opens the
 * host and gives what came to `settleOptOutHost`: a link goes out under it only while it really answers, because an
 * opt-out link that leads nowhere is worse than one that names the platform.
 */
import type { WriteContext } from '../../context.ts';

const label = 'reach';
/** The header that the page behind an opt-out link has, with the platform's own host as its value. */
export const optOutHeader = 'x-opt-out-of';

export const ownOptOutHost = (domain: string): string => `${label}.${domain.toLowerCase()}`;

/** The one record that makes it. Nobody can add a record to a free address. */
export const optOutRecord = (
  mailbox: { readonly domain: string; readonly is_free_address: boolean },
  platformHost: string,
) =>
  mailbox.is_free_address
    ? null
    : { type: 'CNAME', name: ownOptOutHost(mailbox.domain), value: platformHost.replace(/:\d+$/, '') };

/** What to open to see whether the host leads to the platform. No token looks like this, so nobody is opted out. */
export const optOutProbe = (domain: string): string => `https://${ownOptOutHost(domain)}/u/check`;

/** Whether the answer of `optOutProbe` came from this platform, through a certificate that holds for the name. */
export const answersAsPlatform = (headers: Pick<Headers, 'get'>, platformHost: string): boolean =>
  headers.get(optOutHeader) === platformHost;

/**
 * Writes what was found: the own host where it answers as the platform, else none, and then new texts have the
 * platform's host again. Answers the host in force. A mailbox with a free address never has one of its own.
 */
export async function settleOptOutHost(
  ctx: Pick<WriteContext, 'trx' | 'orgId'>,
  mailboxId: string,
  answers: boolean,
): Promise<string | null> {
  const mailbox = await ctx.trx
    .selectFrom('mailboxes')
    .select(['domain', 'is_free_address', 'opt_out_host'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', mailboxId)
    .where('state', '<>', 'removed')
    .forUpdate()
    .executeTakeFirst();
  if (mailbox === undefined) return null;
  const opt_out_host = answers && !mailbox.is_free_address ? ownOptOutHost(mailbox.domain) : null;
  if (opt_out_host !== mailbox.opt_out_host)
    await ctx.trx
      .updateTable('mailboxes')
      .set({ opt_out_host })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', mailboxId)
      .execute();
  return opt_out_host;
}
