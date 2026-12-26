/** What moves a date of the runway queues its computation. Chapter 21 section 28. */
import { createRunwayConsumer } from '@superseo/api/runway';
import type { EventConsumer } from '../api.ts';
import { organizationIds } from '../context.ts';
import { defineConsumer } from '../define.ts';

export default defineConsumer(({ jobs, system }): EventConsumer => {
  const { name, take } = createRunwayConsumer(jobs);
  return {
    name,
    async take(trx, orgId, events) {
      // A switch of the platform is one event of no organization, and it moves the dates of each.
      const orgs = orgId === null ? await organizationIds(system) : [orgId];
      for (const id of orgs) await take(trx, id, events);
    },
  };
});
