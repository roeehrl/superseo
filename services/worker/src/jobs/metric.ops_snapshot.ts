/**
 * Keeps the value of `ops.runway_days` at the end of each day, of the organization and of each product. Chapter 15
 * section 7.9. The other numbers there are counted from records that stay, so a day of theirs can be read later
 * as well, and a copy beside them would be a second truth. This one changes with every yes, and is gone.
 */

import { momentOf } from '@superseo/api/domain/release/zone';
import { runwayDays } from '@superseo/api/runway';
import { z } from 'zod';
import { addDays, localTime } from '../api.ts';
import { writePoints } from '../collecting/index.ts';
import { defineJob, later } from '../define.ts';

const minute = 60_000;
/** 23:55 where the organization is. The clock that queues this is in UTC, so most of them wait for it here. */
const endsAt = 23 * 60 + 55;
/** So long after midnight the value is still that of the day before. After that the day has none. */
const graceMinutes = 30;

export default defineJob({
  kind: 'metric.ops_snapshot',
  payload: z.object({ org_id: z.uuid() }),
  async run({ clock, inOrg, log }, { org_id }) {
    return inOrg(org_id, async (call) => {
      const { trx } = call;
      const now = clock.now();
      const { time_zone } = await trx
        .selectFrom('organizations')
        .select('time_zone')
        .where('id', '=', org_id)
        .executeTakeFirstOrThrow();
      const { date, minutes } = localTime(now, time_zone);
      const isLate = minutes < graceMinutes;
      if (!isLate && minutes < endsAt) {
        return later(momentOf({ date, minutes: endsAt }, time_zone), 'The day is not over there');
      }
      const day = isLate ? addDays(date, -1) : date;
      // The days are counted from the day that the value is of.
      const at = isLate ? new Date(now.getTime() - (minutes + 1) * minute) : now;
      let written = 0;
      for (const { product_id, days } of await runwayDays(trx, org_id, at)) {
        written += await writePoints(call, { product_id, kind: 'runway.compute', time_zone }, [
          { metric: 'ops.runway_days', day, value: days },
        ]);
      }
      log.info({ day, written }, 'The end of a day');
      return undefined;
    });
  },
});
