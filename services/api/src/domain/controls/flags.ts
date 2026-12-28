/** Abuse flags, as the admin app shows them: what tripped, and what waits because of it. 18b section 5.3. */
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { staffNames } from '../fleet/names.ts';
import {
  type Flag,
  heldBy,
  type MailboxFacts,
  mailboxLabels,
  readMailboxes,
  readStops,
  readWaiting,
} from './health.ts';

/** A job wrote these. Only numbers are shown: nothing else in them could be a count. */
const numbersOf = (value: unknown): Record<string, number> =>
  Object.fromEntries(
    Object.entries(z.record(z.string(), z.unknown()).catch({}).parse(value)).filter(
      (entry): entry is [string, number] => typeof entry[1] === 'number',
    ),
  );

interface FlagRow {
  readonly id: string;
  readonly org_id: string;
  readonly org_name: string;
  readonly kind: Flag['kind'];
  readonly mailbox_id: string | null;
  readonly counts: unknown;
  readonly level_passed: unknown;
  readonly raised_at: Date;
  readonly state: Flag['state'];
  readonly resolved_at: Date | null;
  readonly resolved_by: string | null;
  readonly note: string | null;
}

/** The open ones first, then the newest. `closed`: how many that were resolved to add. */
export async function readFlags(
  ctx: ReadContext,
  given: { readonly orgIds: readonly string[]; readonly closed: number; readonly flagId?: string },
): Promise<Flag[]> {
  const orgIds = [...given.orgIds];
  if (orgIds.length === 0) return [];
  const { rows } = await sql<FlagRow>`
    select f.id, f.org_id, o.name as org_name, f.kind, f.mailbox_id, f.counts, f.level_passed, f.raised_at,
      f.state, f.resolved_at, f.resolved_by, f.note
    from (
      select a.*, row_number() over (partition by a.state order by a.resolved_at desc, a.id) as place
      from abuse_flags a where a.org_id = any (${orgIds}::uuid[])
        and (${given.flagId ?? null}::uuid is null or a.id = ${given.flagId ?? null}::uuid)
    ) f join organizations o on o.id = f.org_id
    where f.state = 'open' or f.place <= ${given.closed}
    order by f.state = 'open' desc, coalesce(f.resolved_at, f.raised_at) desc, f.id`.execute(ctx.trx);
  if (rows.length === 0) return [];
  const labels = await mailboxLabels(ctx, orgIds);
  const mailboxes = await readMailboxes(ctx, orgIds);
  const waiting = await readWaiting(ctx, orgIds);
  const stops = await readStops(ctx, orgIds);
  const staff = await staffNames(
    ctx,
    rows.map((row) => row.resolved_by),
  );
  const heldFor = (chosen: readonly MailboxFacts[]) =>
    chosen
      .map((mailbox) => heldBy(mailbox, waiting.get(mailbox.id), stops))
      .reduce(
        (sum, one) => ({ sequences: sum.sequences + one.sequences, messages: sum.messages + one.messages }),
        { sequences: 0, messages: 0 },
      );
  return rows.map(({ mailbox_id, counts, level_passed, resolved_by, ...row }) => ({
    ...row,
    mailbox: mailbox_id === null ? null : { id: mailbox_id, label: labels.get(mailbox_id) ?? 'A mailbox' },
    counts: numbersOf(counts),
    level_passed: numbersOf(level_passed),
    held:
      row.state === 'open'
        ? heldFor(
            mailboxes.filter(
              ({ id, org_id }) => org_id === row.org_id && (mailbox_id === null || id === mailbox_id),
            ),
          )
        : { sequences: 0, messages: 0 },
    stopped_by_platform:
      stops.everything(row.org_id) !== null ||
      stops.sending(row.org_id) !== null ||
      (mailbox_id !== null && stops.mailbox(row.org_id, mailbox_id) !== null),
    resolved_by: resolved_by === null ? null : (staff.get(resolved_by) ?? null),
  }));
}
