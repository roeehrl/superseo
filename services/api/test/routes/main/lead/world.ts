/** What the tests of the changes of a lead read back. */
import type { TestApp } from '@superseo/api/testing';

/** The timeline of a lead, the oldest line first. */
export const linesOf = (app: TestApp, lead_id: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .selectFrom('lead_events')
      .selectAll()
      .where('lead_id', '=', lead_id)
      .orderBy('happened_at')
      .orderBy('created_at')
      .execute(),
  );

const readAll = (app: TestApp, table: 'lead_people' | 'lead_facts' | 'mail_threads', lead_id: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .selectFrom(table)
      .select('id')
      .where('lead_id', '=', lead_id)
      .orderBy('created_at')
      .orderBy('id')
      .execute(),
  );
/** The ids of what stands under a lead. */
export const idsUnder = async (...given: Parameters<typeof readAll>): Promise<string[]> =>
  (await readAll(...given)).map(({ id }) => id);

/** The names of the events that a record had, the oldest first. */
export const eventsOf = async (app: TestApp, record_id: string): Promise<string[]> =>
  (await app.events()).filter((one) => one.record_id === record_id).map(({ name }) => name);
