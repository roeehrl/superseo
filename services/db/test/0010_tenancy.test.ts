/** What migration 0010 adds beyond its shapes: the functions, the trigger and the rules between columns. */
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Caller } from '../src/caller.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing/index.ts';
import { sampleWorld } from '../src/testing/sample.ts';

const a = sampleWorld('a');
const b = sampleWorld('b');
const callerOf = (world: typeof a): Caller => ({
  kind: 'person',
  app: 'app',
  orgId: world.orgId,
  identityId: world.identityId,
});
const nobody: Caller = { kind: 'job', app: 'app' };
const platformJob: Caller = { kind: 'job', app: 'admin' };

let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase();
  for (const world of [a, b]) {
    const name = world === a ? 'a' : 'b';
    await db.api.transaction(callerOf(world), async (trx) => {
      await trx
        .insertInto('identities')
        .values({ id: world.identityId, email: `${name}@x.example`, google_sub: `google-${name}` })
        .execute();
      await trx.insertInto('organizations').values({ id: world.orgId, name }).execute();
      await trx.insertInto('org_settings').values({ org_id: world.orgId }).execute();
      await trx
        .insertInto('memberships')
        .values({ id: world.membershipId, org_id: world.orgId, identity_id: world.identityId, role: 'owner' })
        .execute();
    });
  }
});
afterAll(() => db?.drop());

const notice = (id: string) => ({
  id,
  org_id: a.orgId,
  event: 'standing.paused',
  record_kind: 'standing_approval',
  record_id: a.id('standing'),
  urgency: 'stop',
});

describe('before there is a caller', () => {
  it('finds a person by Google account, and by address in any letter case', async () => {
    const find = (google: string | null, email: string) =>
      db.api.transaction(nobody, async (trx) => {
        const { rows } = await sql<{
          id: string | null;
        }>`select app.find_identity(${google}, ${email}) as id`.execute(trx);
        return rows[0]?.id;
      });
    expect(await find(null, 'A@X.example')).toBe(a.identityId);
    expect(await find('google-b', 'a@x.example')).toBe(b.identityId);
    expect(await find('google-c', 'c@x.example')).toBeNull();
  });

  it('finds an invitation by its token alone', async () => {
    const hash = Buffer.from('hash');
    await db.api.transaction(callerOf(a), (trx) =>
      trx
        .insertInto('invitations')
        .values({ org_id: a.orgId, email: 'b@x.example', role: 'member', token_hash: hash, expires_at: a.at })
        .execute(),
    );
    const find = (token: Buffer) =>
      db.api.transaction(
        callerOf(b),
        async (trx) => (await sql`select * from app.invitation_by_token(${token})`.execute(trx)).rows,
      );
    expect(await find(hash)).toMatchObject([
      { org_id: a.orgId, org_name: 'a', role: 'member', state: 'open' },
    ]);
    expect(await find(Buffer.from('other'))).toEqual([]);
  });
});

describe('people', () => {
  it('list their own organizations, and the people of the one they are in', async () => {
    const [organizations, people] = await db.api.transaction(callerOf(a), async (trx) => [
      (await sql`select * from app.organizations_of_caller()`.execute(trx)).rows,
      (await sql`select * from app.people_of_org()`.execute(trx)).rows,
    ]);
    expect(organizations).toEqual([
      { org_id: a.orgId, org_name: 'a', membership_id: a.membershipId, role: 'owner' },
    ]);
    expect(people).toMatchObject([{ membership_id: a.membershipId, email: 'a@x.example', state: 'active' }]);
    expect(
      await db.api.transaction(
        nobody,
        async (trx) => (await sql`select * from app.people_of_org()`.execute(trx)).rows,
      ),
    ).toEqual([]);
  });

  it('take a device from whoever used it before', async () => {
    const register = (world: typeof a) =>
      db.api.transaction(callerOf(world), async (trx) => {
        await sql`select app.claim_device('push-1')`.execute(trx);
        await trx
          .insertInto('devices')
          .values({ identity_id: world.identityId, kind: 'ios', push_address: 'push-1' })
          .onConflict((conflict) =>
            conflict.columns(['identity_id', 'push_address']).doUpdateSet({ push_on: true }),
          )
          .execute();
      });
    await register(a);
    await register(b);
    await register(b);
    const left = await db.owner.transaction(nobody, (trx) =>
      trx.selectFrom('devices').select('identity_id').execute(),
    );
    expect(left).toEqual([{ identity_id: b.identityId }]);
  });
});

describe('the observability ceiling', () => {
  it('is moved by the admin app and not by the main app', async () => {
    await expect(
      db.api.transaction(callerOf(a), (trx) =>
        trx.updateTable('org_settings').set({ level_ceiling: 'full' }).execute(),
      ),
    ).rejects.toThrow('Only the platform sets the observability ceiling');
    await db.api.transaction(callerOf(a), (trx) =>
      trx.updateTable('org_settings').set({ level_own: 'outcomes' }).execute(),
    );
    const row = await db.admin.transaction({ kind: 'person', app: 'admin', orgId: a.orgId }, (trx) =>
      trx.updateTable('org_settings').set({ level_ceiling: 'read' }).returningAll().executeTakeFirstOrThrow(),
    );
    expect(row).toMatchObject({ level_ceiling: 'read', level_own: 'outcomes' });
  });
});

describe('a notice', () => {
  it('is raised once while it is open, and again after it was closed', async () => {
    const raise = (id: string) =>
      db.api.transaction(callerOf(a), (trx) => trx.insertInto('notifications').values(notice(id)).execute());
    await raise(a.id('one'));
    await expect(raise(a.id('two'))).rejects.toThrow('notifications_one_open_idx');
    await db.api.transaction(callerOf(a), (trx) =>
      trx
        .updateTable('notifications')
        .set({ state: 'closed', closed_at: a.at, closed_event: 'standing.ended' })
        .where('id', '=', a.id('one'))
        .execute(),
    );
    await raise(a.id('two'));
  });

  it('cannot belong to a member of another organization', async () => {
    await expect(
      db.api.transaction(callerOf(a), (trx) =>
        trx
          .insertInto('notifications')
          .values({ ...notice(a.id('three')), record_key: 'x', belongs_to: b.membershipId })
          .execute(),
      ),
    ).rejects.toThrow('notifications_belongs_to_fkey');
  });

  it('is delivered once for a step, and each fact of the delivery is set once', async () => {
    const delivery = {
      id: a.id('delivery'),
      org_id: a.orgId,
      notification_id: a.id('two'),
      membership_id: a.membershipId,
      channel: 'email',
      step: 'first',
      due_at: a.at,
    };
    const send = (id: string) =>
      db.api.transaction(callerOf(a), (trx) =>
        trx
          .insertInto('notification_deliveries')
          .values({ ...delivery, id })
          .execute(),
      );
    await send(delivery.id);
    await expect(send(a.id('again'))).rejects.toThrow('duplicate key');

    const mark = (caller: Caller, sent: string, message: string | null) =>
      db.api.transaction(caller, async (trx) => {
        const { rows } = await sql<{
          done: boolean;
        }>`select app.mark_delivery(${delivery.id}, ${delivery.due_at},
          was_sent_at => ${sent}, message_id => ${message}) as done`.execute(trx);
        return rows[0]?.done;
      });
    expect(await mark(callerOf(b), a.at, null)).toBe(false);
    expect(await mark(callerOf(a), '2027-01-12T09:01:00Z', 'm-1')).toBe(true);
    expect(await mark(callerOf(a), '2027-01-12T09:05:00Z', null)).toBe(true);
    const found = await db.api.transaction(
      nobody,
      async (trx) => (await sql`select * from app.delivery_by_message('m-1')`.execute(trx)).rows,
    );
    expect(found).toEqual([{ org_id: a.orgId, delivery_id: delivery.id, due_at: new Date(a.at) }]);
    const row = await db.api.transaction(callerOf(a), (trx) =>
      trx.selectFrom('notification_deliveries').select('sent_at').executeTakeFirstOrThrow(),
    );
    expect(row.sent_at).toEqual(new Date('2027-01-12T09:01:00Z'));
  });
});

describe('the platform’s own jobs', () => {
  it('go round the organizations', async () => {
    const { rows } = await db.system.transaction(platformJob, (trx) =>
      sql<{ id: string }>`select app.organization_ids() as id`.execute(trx),
    );
    expect(rows.map(({ id }) => id).sort()).toEqual([a.orgId, b.orgId].sort());
  });

  it('make the months that are coming, once', async () => {
    const ensure = () =>
      db.system.transaction(platformJob, async (trx) => {
        const { rows } = await sql<{ name: string }>`select partition_name as name
          from app.ensure_partitions('2027-06-15T00:00:00Z') where partition_name like 'notification_deliveries%'`.execute(
          trx,
        );
        return rows.map(({ name }) => name);
      });
    expect(await ensure()).toEqual(['notification_deliveries_y2027m08', 'notification_deliveries_y2027m09']);
    expect(await ensure()).toEqual([]);
  });

  it('drop what is past its kept-for period, and nothing younger', async () => {
    const at = ['2026-10-05T00:00:00Z', '2026-11-05T00:00:00Z', '2026-11-20T00:00:00Z'];
    await db.api.transaction(callerOf(a), (trx) =>
      trx
        .insertInto('notification_deliveries')
        .values(
          at.map((due_at) => ({
            org_id: a.orgId,
            notification_id: a.id('two'),
            membership_id: a.membershipId,
            channel: 'push',
            step: 'first',
            due_at,
          })),
        )
        .execute(),
    );
    // 90 days before this moment is 12 November 2026.
    const { rows } = await db.system.transaction(platformJob, (trx) =>
      sql`select * from app.expire_monthly('2027-02-10T00:00:00Z') where table_name = 'notification_deliveries'`.execute(
        trx,
      ),
    );
    expect(rows).toEqual([{ table_name: 'notification_deliveries', rows_deleted: 1, partitions_dropped: 1 }]);
    const left = await db.api.transaction(callerOf(a), (trx) =>
      trx.selectFrom('notification_deliveries').select('due_at').where('channel', '=', 'push').execute(),
    );
    expect(left).toEqual([{ due_at: new Date('2026-11-20T00:00:00Z') }]);
  });
});

describe('deleting an organization', () => {
  it('takes every row of it along', async () => {
    await db.owner.transaction(nobody, async (trx) => {
      await trx.deleteFrom('organizations').where('id', '=', a.orgId).execute();
      for (const table of [
        'memberships',
        'org_settings',
        'invitations',
        'notifications',
        'notification_deliveries',
      ] as const) {
        expect(await trx.selectFrom(table).selectAll().where('org_id', '=', a.orgId).execute()).toEqual([]);
      }
    });
  });
});
