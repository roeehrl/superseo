/** Makes the monthly partitions three months ahead. Chapter 25 section 7. */
import { sql } from 'kysely';
import { z } from 'zod';
import { defineJob } from '../define.ts';

export default defineJob({
  kind: 'db.create_partitions',
  payload: z.object({}),
  async run({ asSystem, now, log }) {
    const { rows } = await asSystem((trx) =>
      sql<{ name: string }>`
        select partition_name as name from app.ensure_partitions(${now}::timestamptz, 3)`.execute(trx),
    );
    log.info({ made: rows.map(({ name }) => name) }, 'Partitions');
  },
});
