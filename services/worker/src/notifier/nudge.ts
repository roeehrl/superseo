/** The job `notify.nudge`: the next nudge, the backup person, every owner. Chapter 28 sections 8.1 and 8.2. */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { type Step, tell } from './deliveries.ts';
import { unnamedRule } from './notices.ts';
import { inOrg, type NotifierParts } from './parts.ts';
import { backupPerson, everyOwner, firstToTell, type Person, type Rule } from './people.ts';
import type { NoticeRow } from './rows.ts';
import { endNotice, isOpen, keepTimes } from './settle.ts';
import { readThing, type Thing } from './things.ts';
import { hour, minute, nextNudge, startOf } from './timing.ts';

export async function lockNotice(trx: Trx, id: string): Promise<NoticeRow | undefined> {
  return trx.selectFrom('notifications').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
}

export const ruleOf = async (trx: Trx, event: string): Promise<Rule | undefined> =>
  (await trx.selectFrom('notification_rules').selectAll().where('event', '=', event).executeTakeFirst()) ??
  unnamedRule(event);

/** Everyone who is on the notice by now: who was told first, and who joined at 4 and at 24 hours. */
export async function onNotice(
  trx: Trx,
  notice: NoticeRow,
  rule: Rule,
  thing: Pick<Thing, 'owner' | 'needs'>,
): Promise<readonly Person[]> {
  const first = await firstToTell(trx, notice.org_id, rule, thing);
  const backup = notice.told_backup_at === null ? null : await backupPerson(trx, notice.org_id);
  const owners = notice.told_owners_at === null ? [] : await everyOwner(trx);
  const all = [...first, ...(backup === null ? [] : [backup]), ...owners];
  return [...new Map(all.map((person) => [person.membership_id, person])).values()];
}

const profileProposed = 'product.profile_proposed';
/** The profile's one reminder has its time on the product, 2 days after it was proposed (21 section 2). */
const isProfileReminder = (notice: NoticeRow, now: Date): boolean =>
  notice.event === profileProposed &&
  notice.next_nudge_at === null &&
  notice.nudge_count === 0 &&
  now.getTime() - notice.created_at.getTime() >= 24 * hour;

/**
 * Whether a nudge that was held, by quiet hours or by a service that was down, was for an end that the thing
 * has no more: a discussion was opened meanwhile, or it ends later. The one after a snooze is for its date.
 */
export function isNudgeOver(
  row: { readonly step: string; readonly due_at: Date },
  notice: NoticeRow,
  rule: Rule,
  thing: Pick<Thing, 'ends_at'>,
  now: Date,
): boolean {
  if (row.step !== 'nudge' || rule.nudge_before_end_minutes === null) return false;
  if (notice.event === profileProposed || row.due_at.getTime() === notice.snoozed_until?.getTime())
    return false;
  if (thing.ends_at === null) return true;
  return thing.ends_at.getTime() - rule.nudge_before_end_minutes * minute > now.getTime();
}

export function nudge(parts: NotifierParts, orgId: string, notificationId: string): Promise<void> {
  return inOrg(parts, 'notify.nudge', orgId, async (call) => {
    const { trx } = call;
    const now = call.clock.now();
    let notice = await lockNotice(trx, notificationId);
    if (notice === undefined || !isOpen(notice) || notice.urgency === 'fyi') return;
    const snoozed = notice.state === 'snoozed';
    if (snoozed && (notice.snoozed_until === null || notice.snoozed_until > now)) return;
    const rule = await ruleOf(trx, notice.event);
    const thing = await readThing(trx, notice);
    // Someone acted, or it ended, between the plan of a nudge and its time.
    if (thing === null || !thing.waits) return endNotice(call, parts.machines, notice, null);
    if (rule === undefined) return;

    const start = startOf(notice, now);
    // Its record may have changed with no event that told of it.
    if (!snoozed) notice = await keepTimes(trx, notice, rule, thing, now);
    const due = snoozed ? notice.snoozed_until : notice.next_nudge_at;
    if ((due !== null && due <= now) || isProfileReminder(notice, now)) {
      const people = await onNotice(trx, notice, rule, thing);
      // A nudge that comes late is one nudge, and the next one keeps its own time.
      const next_nudge_at = nextNudge(rule, start, thing.ends_at, now);
      await parts.machines.transition(call, {
        table: 'notifications',
        id: notice.id,
        to: 'nudged',
        set: {
          next_nudge_at,
          nudge_count: notice.nudge_count + 1,
          ends_at: thing.ends_at,
          // The date it was left until stays, since the times of the next steps are counted from it.
          ...(snoozed ? { snoozed_until: notice.snoozed_until } : {}),
        },
      });
      const told: NoticeRow = { ...notice, state: 'nudged', ends_at: thing.ends_at };
      await tell(call, { notice: told, rule, step: 'nudge', due_at: due ?? now }, people);
      notice = told;
    }
    if (notice.urgency === 'stop') await passOn(call, parts, { notice, rule, thing, start });
  });
}

interface PassingOn {
  readonly notice: NoticeRow;
  readonly rule: Rule;
  readonly thing: Thing;
  readonly start: Date;
}

/** To the backup person after 4 hours, and to every owner after 24. */
async function passOn(call: PortCall<Trx>, parts: NotifierParts, passing: PassingOn): Promise<void> {
  const { rule, thing, start } = passing;
  let { notice } = passing;
  const now = call.clock.now();
  const at = (minutes: number | null) =>
    minutes === null ? null : new Date(start.getTime() + minutes * minute);
  const backupAt = at(rule.backup_after_minutes);
  const ownersAt = at(rule.owners_after_minutes);

  if (backupAt !== null && backupAt <= now && notice.told_backup_at === null) {
    const backup = await backupPerson(call.trx, notice.org_id);
    // With no backup person the step is skipped, and the notice goes to the owners later.
    if (backup !== null) notice = await join({ told_backup_at: now }, [backup], backupAt);
  }
  if (ownersAt !== null && ownersAt <= now && notice.told_owners_at === null) {
    await join({ told_owners_at: now }, await everyOwner(call.trx), ownersAt);
  }

  async function join(
    told: Partial<Pick<NoticeRow, 'told_backup_at' | 'told_owners_at'>>,
    people: readonly Person[],
    due_at: Date,
  ): Promise<NoticeRow> {
    const already = new Set((await onNotice(call.trx, notice, rule, thing)).map((one) => one.membership_id));
    const more = people.filter(({ membership_id }) => !already.has(membership_id));
    const { id, state } = notice;
    if (more.length > 0 && state !== 'escalated') {
      await parts.machines.transition(call, { table: 'notifications', id, to: 'escalated', set: told });
    } else {
      await call.trx.updateTable('notifications').set(told).where('id', '=', id).execute();
      if (more.length > 0) {
        await call.emit({
          name: 'notice.escalated',
          record: { kind: 'notification', id },
          product_id: notice.product_id,
          state_before: state,
          state_after: state,
        });
      }
    }
    const step: Step = 'escalation';
    await tell(call, { notice, rule, step, due_at }, more);
    return { ...notice, ...told, state: more.length > 0 ? 'escalated' : state };
  }
}
