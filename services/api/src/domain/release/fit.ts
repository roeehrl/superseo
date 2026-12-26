/**
 * What no yes can let out: a request for it is refused, whoever asks and whether a standing approval covers
 * it or not. Chapter 21 section 8, "refused when".
 */
import { refuse } from '@superseo/api-contract/ops';
import type { Trx } from '@superseo/db';
import { type HeldCheck, readChecks, stopping, whyStopped } from './checks.ts';
import type { AboutItem, ItemFacts } from './facts.ts';
import { recipientsOf, timesOf } from './payload.ts';

const domainOf = (address: string): string => address.slice(address.lastIndexOf('@') + 1);

/** The addresses among these that are on the do-not-contact list, themselves or by their domain. */
export async function suppressed(trx: Trx, orgId: string, addresses: readonly string[]): Promise<string[]> {
  const given = [...new Set(addresses.map((address) => address.trim().toLowerCase()))];
  if (given.length === 0) return [];
  const rows = await trx
    .selectFrom('suppression')
    .select(['kind', 'value'])
    .where('org_id', '=', orgId)
    .where('lifted_at', 'is', null)
    .where((eb) =>
      eb.or([
        eb.and([eb('kind', '=', 'address'), eb('value', 'in', given)]),
        eb.and([eb('kind', '=', 'domain'), eb('value', 'in', given.map(domainOf))]),
      ]),
    )
    .execute();
  const held = new Set(rows.map((row) => `${row.kind}:${row.value.toLowerCase()}`));
  return given.filter((address) => held.has(`address:${address}`) || held.has(`domain:${domainOf(address)}`));
}

/** Every address that an item is written to: the ones its payload states, and the people of its records. */
export const addressesOf = (item: AboutItem, facts: ItemFacts): string[] =>
  [...recipientsOf(item.payload), ...facts.people.map(({ email }) => email ?? '')].filter((address) =>
    address.includes('@'),
  );

/** Whether what leaves from a mailbox says to which addresses. Without them nobody can hold it to the list. */
export function namesRecipients(item: AboutItem): boolean {
  if (item.mailbox_id === null) return true;
  const to = recipientsOf(item.payload);
  return to.length > 0 && to.every((address) => address.includes('@'));
}

/** The approved listing text goes to many directories, once to each. Chapter 13 section 5.14. */
async function sentToThisPlace(trx: Trx, orgId: string, item: AboutItem): Promise<boolean> {
  const row = await trx
    .selectFrom('approvals')
    .select('id')
    .where('org_id', '=', orgId)
    .where('state', '=', 'used')
    .where('draft_version_id', '=', item.draft_version_id)
    .where('venue_id', '=', item.venue_id)
    .executeTakeFirst();
  return row !== undefined;
}

export const sendingStates: readonly string[] = ['ramping', 'sending'];

/** Refuses an item that may not be asked for. Answers its checks, which the release step reads next. */
export async function checkFit(
  trx: Trx,
  orgId: string,
  item: AboutItem,
  facts: ItemFacts,
  now: Date,
): Promise<readonly HeldCheck[]> {
  if (item.draft_version_id !== null && facts.version === null) throw refuse.notFound('draft version');
  if (item.account_id !== null && facts.account === null) throw refuse.notFound('account');
  if (item.mailbox_id !== null && facts.mailbox === null) throw refuse.notFound('mailbox');
  if (item.venue_id !== null && facts.place === null) throw refuse.notFound('place');
  const { version, account, mailbox } = facts;
  if (version !== null) {
    const goesElsewhere =
      version.draft_state === 'sent' &&
      item.standing_kind === 'directory_form' &&
      !(await sentToThisPlace(trx, orgId, item));
    if (version.draft_state === 'discarded' || (version.draft_state === 'sent' && !goesElsewhere)) {
      throw refuse.state(version.draft_state, 'Save a new draft.', 'draft.save');
    }
    if (version.draft_state === 'sent_back') {
      throw refuse.state('sent back', 'A person sent it back. Save a new version first.', 'draft.save');
    }
    if (version.draft_state === 'stale') {
      throw refuse.state('stale', 'What it rests on changed. Run its checks again.', 'draft.recheck');
    }
  }
  const checks = version === null ? [] : await readChecks(trx, orgId, version.id);
  const stopped = stopping(checks);
  if (stopped !== undefined) {
    throw refuse.guardrail(stopped.check, whyStopped(stopped), { operation: 'draft.save', screen: 'Draft' });
  }
  if (account !== null) {
    if (account.removed) throw refuse.state('removed', 'Connect the account again.');
    if (account.paused) {
      throw refuse.paused('The account is paused.', { operation: 'account.resume', screen: 'Accounts' });
    }
  }
  if (mailbox !== null && !sendingStates.includes(mailbox.state)) {
    throw refuse.state(
      mailbox.state.replaceAll('_', ' '),
      'The mailbox is not sending. Look at its checks on Mailboxes.',
      'outreach.mailbox_check',
    );
  }
  if (!namesRecipients(item)) {
    throw refuse.invalid('to', 'Say to which address it is sent.');
  }
  const [blocked] = await suppressed(trx, orgId, addressesOf(item, facts));
  if (blocked !== undefined) {
    throw refuse.guardrail(
      'do_not_contact',
      `${blocked} is on the do-not-contact list. Remove that person and ask again.`,
    );
  }
  const last = timesOf(item.payload).ends_at;
  if (last !== null && last <= now) throw refuse.expired('Its last day has passed. Choose a later one.');
  return checks;
}
