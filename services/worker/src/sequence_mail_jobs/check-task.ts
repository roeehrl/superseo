/**
 * The task of a sending check that fails: chapter 14 sections 4.2, 4.4 and 10. It is for the member whose mailbox it
 * is, names each record that is missing and where it goes, and is done once the gated checks pass.
 */

import { raiseTask } from '@superseo/api/machines';
import type { StoredChecks } from '@superseo/api/outreach';
import type { TaskKind } from '@superseo/api-contract/manifest/task-kinds';
import { sql } from 'kysely';
import { closeTasks } from '../agent_reading_jobs/tasks.ts';
import type { WriteContext } from '../api.ts';

/** A mailbox that is being set up, and one that was at work. */
const kinds = {
  setup: { kind: 'outreach.mailbox_setup', minutes: 30 },
  repair: { kind: 'outreach.reconnect', minutes: 5 },
} as const satisfies Record<string, { kind: TaskKind; minutes: number }>;

function wordsOf(checks: StoredChecks, failing: readonly (keyof StoredChecks)[]): string {
  return failing
    .flatMap((key) => {
      const { problem, record_to_add } = checks[key] ?? {};
      if (record_to_add == null) return problem ?? [];
      const { type, name, value } = record_to_add;
      return `${problem ?? ''} The ${type} record at ${name}: ${value}`.trim();
    })
    .join(' ');
}

/** An organization with no product has nobody's work in the mailbox. */
export async function askForRecords(
  ctx: WriteContext,
  mailboxId: string,
  given: {
    readonly checks: StoredChecks;
    readonly failing: readonly (keyof StoredChecks)[];
    readonly was_at_work: boolean;
  },
): Promise<void> {
  const { rows } = await sql<{ address: string; owner_member_id: string; product_id: string }>`
    select m.address, m.owner_member_id, p.id as product_id from mailboxes m
      join products p on p.org_id = m.org_id and p.state <> 'archived'
    where m.org_id = ${ctx.orgId} and m.id = ${mailboxId}
    order by exists (select from sequences s where s.org_id = p.org_id and s.product_id = p.id
      and s.mailbox_id = m.id and s.state in ('running', 'paused', 'paused_itself')) desc, p.created_at, p.id
    limit 1`.execute(ctx.trx);
  const [mailbox] = rows;
  if (mailbox === undefined) return;
  const id = await raiseTask(ctx.port, {
    ...(given.was_at_work ? kinds.repair : kinds.setup),
    product_id: mailbox.product_id,
    title: `Mend the sending checks of ${mailbox.address}`,
    reason: `${wordsOf(given.checks, given.failing)} Nothing leaves this mailbox until they pass. They run again every day and when you ask.`,
    record: { kind: 'mailbox', id: mailboxId },
  });
  if (id === null) return;
  await ctx.trx
    .updateTable('tasks')
    .set({ owner_id: mailbox.owner_member_id })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .execute();
}

export const recordsAreThere = (ctx: WriteContext, mailboxId: string): Promise<void> =>
  closeTasks(ctx.port, { kind: 'mailbox', id: mailboxId }, [kinds.setup.kind, kinds.repair.kind]);
