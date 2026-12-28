/** The notifier in a whole worker, on the test's clock: events are written, and the sweep does the rest. */

import { createReleaseWorld } from '@superseo/api/testing/release';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { buildDevice } from '@superseo/testing/builders/tenancy';
import { createFakePlatformMail } from '@superseo/testing/fakes/platform-mail';
import { createFakePush } from '@superseo/testing/fakes/push';
import { people } from '@superseo/testing/world';
import seedRules from '../../../../db/seed/20_notification_rules.ts';
import { jobCall } from '../../api.ts';
import { createTestWorker } from '../../testing.ts';
import { createNotifier, type PlatformAlerts, useNotifier } from '../index.ts';

export const minute = 60_000;
export const hour = 60 * minute;
export const day = 24 * hour;
export type PersonName = 'dana' | 'omar' | 'lin' | 'sam';

export async function createNotifierWorld() {
  const release = await createReleaseWorld();
  const { app, clock, build, org_id } = release;
  const worker = await createTestWorker(app);
  const { services } = worker.worker;
  await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    // A deploy runs every seed again.
    await seedRules(trx);
    await seedRules(trx);
  });
  const mail = createFakePlatformMail({ clock });
  const push = createFakePush();
  const pages: Parameters<PlatformAlerts['page']>[0][] = [];
  const notifier = createNotifier({
    app: services.app,
    system: services.system,
    clock,
    ids: services.ids,
    log: services.log,
    jobs: services.ports.jobs,
    machines: services.ports.machines,
    mailer: mail.mailer,
    push: push.port,
    alerts: {
      async page(alert) {
        pages.push(alert);
      },
    },
    appOrigin: services.config.api.appOrigin,
  });
  useNotifier(services, notifier);
  await worker.tick();

  const inOrg = <Result>(work: (call: PortCall<Trx>) => Promise<Result>, orgId = org_id): Promise<Result> =>
    services.app.transaction({ kind: 'job', app: 'app', orgId }, (trx) =>
      work(
        jobCall({ trx, jobKind: 'sweep.timers', orgId, clock, ids: services.ids, jobs: services.ports.jobs }),
      ),
    );

  /** A tick each `step`, so that everything has its own time, until so long has passed. */
  async function pass(ms: number, step = 30 * minute): Promise<void> {
    const until = clock.now().getTime() + ms;
    while (clock.now().getTime() < until) {
      clock.advanceTo(new Date(Math.min(until, clock.now().getTime() + step)));
      await worker.tick();
    }
  }

  const change = (table: string, id: string, set: object) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      await trx
        .updateTable(table as 'notifications')
        .set(set)
        .where('id', '=', id)
        .execute();
    });

  /** As the job that checks connections would: the state with its event, and then what that queued. */
  async function moveConnection(id: string, state: 'lost' | 'healthy'): Promise<void> {
    await change('connections', id, { state, state_at: clock.now() });
    await inOrg((call) =>
      call.emit({
        name: `connection.${state}`,
        record: { kind: 'connection', id },
        state_before: state === 'lost' ? 'healthy' : 'lost',
        state_after: state,
      }),
    );
    await worker.work();
  }

  return {
    ...release,
    set: change,
    worker,
    notifier,
    services,
    mail,
    push,
    pages,
    inOrg,
    pass,
    tick: () => worker.tick(),
    /** Hands on the events that an operation of the API wrote. The jobs of a test app are fakes. */
    async dispatch(): Promise<void> {
      await worker.add('event.dispatch', { org_id });
      await worker.work();
    },
    phone: (name: PersonName, values: object = {}) =>
      buildDevice(build, {
        identity_id: people[name].identityId,
        push_address: `phone-of-${name}`,
        push_on: true,
        ...values,
      }),
    /** A connection of a member, and the moment it is lost. */
    async loseConnection(name: PersonName = 'lin'): Promise<string> {
      const { id } = await build.row('connections', {
        org_id,
        provider: 'google_search_console',
        kind: 'numbers',
        credential_kind: 'oauth',
        connected_at: build.at(),
        label: 'Search figures',
        state: 'healthy',
        owner_id: people[name].membershipId,
        connected_by: people[name].membershipId,
      });
      await moveConnection(id, 'lost');
      return id;
    },
    moveConnection,
    /** Every notice, first to last. */
    notices: () =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.selectFrom('notifications').selectAll().orderBy('created_at').orderBy('id').execute(),
      ),
    deliveries: () =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.selectFrom('notification_deliveries').selectAll().orderBy('created_at').orderBy('id').execute(),
      ),
    /** Who got pushes. */
    pushed: () => push.sent.map(({ device }) => device.push_address.replace('phone-of-', '')),
    async close() {
      await worker.close();
      await app.close();
    },
  };
}
export type NotifierWorld = Awaited<ReturnType<typeof createNotifierWorld>>;
