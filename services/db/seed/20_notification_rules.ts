/** The platform's rule for each event that reaches a person. Chapter 28 section 8.4, chapter 27 section 2. */
import { noticeRules } from '@superseo/api-contract/manifest/notices';
import type { Seed } from '../src/seed.ts';

const rows = noticeRules.map((rule) => ({
  event: rule.event,
  urgency: rule.urgency,
  channels: [...rule.channels],
  nudge_after_minutes: [...rule.nudge_after_minutes],
  nudge_every_minutes: rule.nudge_every_minutes,
  nudge_before_end_minutes: rule.nudge_before_end_minutes,
  reaches: rule.reaches,
  backup_after_minutes: rule.backup_after_minutes,
  owners_after_minutes: rule.owners_after_minutes,
}));

const seed: Seed = async (trx) => {
  await trx
    .insertInto('notification_rules')
    .values(rows)
    .onConflict((conflict) =>
      conflict.column('event').doUpdateSet((row) => ({
        urgency: row.ref('excluded.urgency'),
        channels: row.ref('excluded.channels'),
        nudge_after_minutes: row.ref('excluded.nudge_after_minutes'),
        nudge_every_minutes: row.ref('excluded.nudge_every_minutes'),
        nudge_before_end_minutes: row.ref('excluded.nudge_before_end_minutes'),
        reaches: row.ref('excluded.reaches'),
        backup_after_minutes: row.ref('excluded.backup_after_minutes'),
        owners_after_minutes: row.ref('excluded.owners_after_minutes'),
      })),
    )
    .execute();
  // An event that a release no longer tells makes no notice.
  await trx
    .deleteFrom('notification_rules')
    .where(
      'event',
      'not in',
      rows.map((row) => row.event),
    )
    .execute();
};
export default seed;
