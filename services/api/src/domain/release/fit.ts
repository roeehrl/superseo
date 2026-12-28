/**
 * What no yes can let out: a request for it is refused, whoever asks and whether a standing approval covers
 * it or not. Chapter 21 section 8, "refused when".
 */
import { refuse } from '@superseo/api-contract/ops';
import type { Trx } from '@superseo/db';
import { entriesFor } from '../outreach/list.ts';
import { vetoedReason } from '../tasks_drafts/hold-reasons.ts';
import { type HeldCheck, readChecks, stopping, whyStopped } from './checks.ts';
import type { AboutItem, ItemFacts } from './facts.ts';
import { recipientsOf, timesOf } from './payload.ts';

/** The addresses among these that are on the do-not-contact list, themselves or by a domain over them. */
export async function suppressed(trx: Trx, orgId: string, addresses: readonly string[]): Promise<string[]> {
  const held: string[] = [];
  for (const address of new Set(addresses.map((one) => one.trim().toLowerCase())))
    if ((await entriesFor(trx, orgId, { kind: 'address', value: address })).length > 0) held.push(address);
  return held;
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

export interface Leniency {
  /** A person is to read what failed, so a check that failed does not refuse the request. */
  readonly reads?: boolean;
  /** For the yes: what only makes a send wait, a pause of the account or of the mailbox, does not refuse it. */
  readonly holds?: boolean;
}

async function assertNotVetoed(trx: Trx, orgId: string, taskId: string | null): Promise<void> {
  if (taskId === null) return;
  const task = await trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', orgId)
    .where('id', '=', taskId)
    .where('state', '=', 'held')
    .where('held_reason', '=', vetoedReason)
    .executeTakeFirst();
  if (task !== undefined)
    throw refuse.state('held', 'Its plan rests on knowledge that your organization vetoed.', 'task.get');
}

/** Refuses an item that may not be asked for. Answers its checks, which the release step reads next. */
export async function checkFit(
  trx: Trx,
  orgId: string,
  item: AboutItem,
  facts: ItemFacts,
  now: Date,
  { reads = false, holds = false }: Leniency = {},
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
  await assertNotVetoed(trx, orgId, item.task_id);
  const checks = version === null ? [] : await readChecks(trx, orgId, version.id);
  const stopped = stopping(checks);
  if (stopped !== undefined && !(reads && stopped.stands === 'fail')) {
    throw refuse.guardrail(stopped.check, whyStopped(stopped), { operation: 'draft.save', screen: 'Draft' });
  }
  if (account !== null) {
    if (account.removed) throw refuse.state('removed', 'Connect the account again.');
    if (account.connection_state === 'lost') {
      throw refuse.state(
        'lost',
        'The connection of the account was lost. Reconnect it first.',
        'connection.reconnect',
      );
    }
    if (account.paused && !holds) {
      throw refuse.paused('The account is paused.', { operation: 'account.resume', screen: 'Accounts' });
    }
  }
  if (mailbox !== null) {
    if (mailbox.connection_state === 'lost') {
      throw refuse.state(
        'lost',
        'The connection of the mailbox was lost. Reconnect it first.',
        'connection.reconnect',
      );
    }
    if (!sendingStates.includes(mailbox.state) && !(holds && mailbox.state !== 'removed')) {
      throw refuse.state(
        mailbox.state.replaceAll('_', ' '),
        'The mailbox is not sending. Look at its checks on Mailboxes.',
        'outreach.mailbox_check',
      );
    }
  }
  if (facts.source_connection_state === 'lost') {
    throw refuse.state(
      'lost',
      'The connection of the source was lost. Reconnect it first.',
      'connection.reconnect',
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
