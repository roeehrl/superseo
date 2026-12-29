/** The caller's devices, and a test to them. Chapter 05 sections 6.5 and 6.7, chapter 18b sections 3.6 and 6.8. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/notification';
import { sql } from 'kysely';
import type { WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  type Device,
  ownIdentity,
  ownMembership,
  ownSession,
  pushTargetProblem,
  showDevices,
} from '../../../domain/connected_events/index.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

/**
 * A session stands on one device. When its phone got a new token, or its browser a new subscription, the one
 * before is gone, and nothing is sent to it any more.
 */
async function standOn(ctx: WriteContext, identityId: string, deviceId: string): Promise<void> {
  const sessionId = ownSession(ctx);
  if (sessionId === null) return;
  const session = await ctx.trx
    .selectFrom('sessions')
    .select('device_id')
    .where('identity_id', '=', identityId)
    .where('id', '=', sessionId)
    .executeTakeFirst();
  if (session === undefined || session.device_id === deviceId) return;
  await ctx.trx
    .updateTable('sessions')
    .set({ device_id: deviceId })
    .where('identity_id', '=', identityId)
    .where('id', '=', sessionId)
    .execute();
  if (session.device_id === null) return;
  await ctx.trx
    .deleteFrom('devices')
    .where('identity_id', '=', identityId)
    .where('id', '=', session.device_id)
    .where(({ not, exists, selectFrom }) =>
      not(exists(selectFrom('sessions').select('id').whereRef('device_id', '=', 'devices.id'))),
    )
    .execute();
}

const isSame = (
  device: Device,
  wanted: Pick<Device, 'kind' | 'name' | 'push_on'> & {
    web_push_keys: { p256dh: string; auth: string } | null;
  },
): boolean => {
  const keys = device.web_push_keys as { p256dh?: unknown; auth?: unknown } | null;
  return (
    device.kind === wanted.kind &&
    device.name === wanted.name &&
    device.push_on === wanted.push_on &&
    keys?.p256dh === wanted.web_push_keys?.p256dh &&
    keys?.auth === wanted.web_push_keys?.auth
  );
};

export default mainPart(contracts, {
  'notification.test_send': {
    async run(ctx) {
      const membershipId = ownMembership(ctx);
      const devices = await ctx.trx
        .selectFrom('devices')
        .select(['id', 'name'])
        .where('identity_id', '=', ownIdentity(ctx))
        .where('push_on', '=', true)
        .orderBy('created_at')
        .orderBy('id')
        .execute();
      if (devices.length === 0) {
        throw refuse.state(
          'not sent',
          'None of your devices takes a push. Email alerts do not need a registered device; push tests require installing the phone app or allowing notices in this browser.',
          'notification.device_register',
        );
      }
      await ctx.enqueue({
        kind: 'notify.send',
        payload: { membership_id: membershipId },
        // Pressed twice before it went out, it is one test.
        key: `notify.send:test:${membershipId}`,
      });
      ctx.record({ kind: 'membership', id: membershipId });
      ctx.audit({ details: { devices: devices.length } });
      return { devices };
    },
  },

  'notification.device_list': {
    async run(ctx, input) {
      const rows = await ctx.trx
        .selectFrom('devices')
        .selectAll()
        .where('identity_id', '=', ownIdentity(ctx))
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => row,
      );
      return { ...page, items: await showDevices(ctx, page.items) };
    },
  },

  'notification.device_register': {
    async run(ctx, { kind, name, push_address, web_push_keys, push_on }) {
      const { trx, now } = ctx;
      const identityId = ownIdentity(ctx);
      const problem = pushTargetProblem({ kind, push_address, web_push_keys });
      if (problem !== null) throw refuse.invalid(problem.field, problem.text);
      const wanted = { kind, name, push_on, web_push_keys: web_push_keys ?? null };

      // Whoever used this phone before is told nothing on it any more.
      await sql`select app.claim_device(${push_address})`.execute(trx);
      const before = await trx
        .selectFrom('devices')
        .selectAll()
        .where('identity_id', '=', identityId)
        .where('push_address', '=', push_address)
        .forUpdate()
        .executeTakeFirst();
      const device = await trx
        .insertInto('devices')
        .values({ id: ctx.ids.next(), identity_id: identityId, push_address, last_seen_at: now, ...wanted })
        .onConflict((oc) =>
          oc.columns(['identity_id', 'push_address']).doUpdateSet({ last_seen_at: now, ...wanted }),
        )
        .returningAll()
        .executeTakeFirstOrThrow();
      await standOn(ctx, identityId, device.id);
      // The app registers at every start. That it was seen is no change to tell of.
      if (before !== undefined && isSame(before, wanted)) ctx.unchanged();
      else ctx.record({ kind: 'device', id: device.id, name });
      const [shown] = await showDevices(ctx, [device]);
      if (shown === undefined) throw new Error('A device was registered and is not shown');
      return shown;
    },
  },

  'notification.device_remove': {
    async run(ctx, { device_id }) {
      const gone = await ctx.trx
        .deleteFrom('devices')
        .where('identity_id', '=', ownIdentity(ctx))
        .where('id', '=', device_id)
        .returning('name')
        .executeTakeFirst();
      if (gone === undefined) throw refuse.notFound('device');
      ctx.record({ kind: 'device', id: device_id, name: gone.name });
      return { device_id, removed: true as const };
    },
  },
});
