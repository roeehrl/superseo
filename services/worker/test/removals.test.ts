/** The end of a removed connection at its provider, from `connection.disconnect` to the task of a person. */
import type { Log } from '@superseo/api';
import { codonic, people, tidewater } from '@superseo/api/testing';
import { buildConnection, buildConnectionSecret } from '@superseo/testing/builders/connections_browser';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildOrganization } from '@superseo/testing/builders/tenancy';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  credential as blueskyCredential,
  mina,
} from '../../../packages/connectors/test/bluesky.recordings.ts';
import { connectProvider, createTestWorker } from '../src/testing.ts';
import { createWorld, hour, minute, outcomes, type World } from './platform_upkeep/world.ts';

const org_id = codonic.id;
const kind = 'connection.end_access';
/** The waits of its retry, and one try more than those. */
const waits = [minute, 5 * minute, 30 * minute, 2 * hour];
let world: World;
const query = async (text: string, values: unknown[] = []) =>
  (await world.app.database.pool('superseo_owner').query(text, values)).rows;

beforeAll(async () => {
  world = await createWorld();
  await buildProduct(world.app.build, { org_id, key: 'pad' });
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.worker.pool.query('delete from graphile_worker._private_jobs');
  world.answer(() => new Response(''));
  await world.app.clock.advance(1_000);
});

let n = 0;
const onX = (of = org_id, values = {}) => {
  n += 1;
  return connectProvider(world.app, {
    org_id: of,
    provider: 'x',
    credential: {
      client_id: 'the-client',
      client_secret: 'the-secret',
      access_token: `access-${n}`,
      refresh_token: `refresh-${n}`,
    },
    values: { label: `X ${n}`, kind: 'network', external_id: `${n}`, ...values },
  });
};
const disconnect = (connection_id: string) =>
  world.app.as.admin.ok('connection.disconnect', { connection_id });
/** The job as the operation queued it. */
const queue = async () => {
  const job = world.app.fakes.jobs.of(kind).at(-1);
  if (job === undefined) throw new Error('Nothing was queued');
  await world.worker.add(kind, job.payload, { key: job.key ?? '' });
};
const work = async () => outcomes(await world.workThrough(), kind);
const again = async (connection_id: string, of = org_id) => {
  await world.worker.add(kind, { org_id: of, connection_id });
  return work();
};
const credentialsOf = async (id: string) =>
  (await query('select 1 from connection_secrets where connection_id = $1', [id])).length;
/** What the log says of the end, one line for each time that a credential was deleted. */
const loggedEnds = async (id: string) =>
  (
    await query(
      `select details ->> 'ended_at_provider' as ended, outcome, job_kind from audit_log
       where record_id = $1 and details ->> 'credential_deleted' = 'true'`,
      [id],
    )
  ).map(({ ended, ...row }) => ({ ...row, ended: ended === 'true' }));
const tasksOf = (id: string) => query('select title, state, reason from tasks where record_id = $1', [id]);
const revoked = () =>
  world.asked.filter(({ url }) => url.includes('/oauth2/revoke')).map(({ body }) => String(body));

describe('connection.end_access', () => {
  it('ends the access once the connection is removed, deletes the credential, and asks nobody', async () => {
    const id = await onX();
    expect(await disconnect(id)).toMatchObject({ ended_at_provider: true });
    expect(world.app.fakes.jobs.of(kind).at(-1)).toMatchObject({
      payload: { org_id, connection_id: id },
      key: `${kind}:${id}`,
    });
    expect(world.asked).toEqual([]);
    expect(await credentialsOf(id)).toBe(1);
    const before = (await world.app.events()).length;
    await queue();
    expect(await work()).toEqual(['done']);
    expect(revoked()).toEqual([`token=refresh-${n}`, `token=access-${n}`]);
    expect(await credentialsOf(id)).toBe(0);
    expect(await loggedEnds(id)).toEqual([{ outcome: 'ok', job_kind: kind, ended: true }]);
    expect(await tasksOf(id)).toEqual([]);
    expect(await world.app.find('connections', id)).toMatchObject({
      state: 'removed',
      removed_by: people.omar.membershipId,
    });
    // `connection.removed` came with the removal, and the job has no event of its own.
    expect((await world.app.events()).length).toBe(before);

    expect(await again(id)).toEqual(['done']);
    expect(revoked()).toHaveLength(2);
    expect(await loggedEnds(id)).toHaveLength(1);
  });

  it('keeps the credential while the provider is down, and ends the access when it is back', async () => {
    const id = await onX();
    await disconnect(id);
    await queue();
    world.answer(() => new Response('', { status: 503 }));
    expect(await work()).toEqual(['tried_again']);
    expect(await credentialsOf(id)).toBe(1);
    expect(await loggedEnds(id)).toEqual([]);
    expect(await tasksOf(id)).toEqual([]);
    const [job] = await world.worker.queued(kind);
    expect(job?.last_error).toBe('Error: The provider did not confirm that the access ended');

    world.answer(() => new Response(''));
    await world.app.clock.advance(minute);
    expect(await work()).toEqual(['done']);
    expect(await loggedEnds(id)).toMatchObject([{ ended: true }]);
    expect(await credentialsOf(id)).toBe(0);
    expect(await tasksOf(id)).toEqual([]);
  });

  it('deletes the credential at the last try all the same, and a person ends the access', async () => {
    const id = await onX();
    await disconnect(id);
    await queue();
    world.answer(() => new Response('', { status: 503 }));
    const ends = await work();
    for (const wait of waits) {
      expect(await credentialsOf(id)).toBe(1);
      await world.app.clock.advance(wait);
      ends.push(...(await work()));
    }
    expect(ends).toEqual([...waits.map(() => 'tried_again'), 'done']);
    expect(await credentialsOf(id)).toBe(0);
    expect(await loggedEnds(id)).toMatchObject([{ ended: false }]);
    expect(await tasksOf(id)).toEqual([
      {
        title: 'End the access at X',
        state: 'needs_person',
        reason: `The connection X ${n} was removed, and X did not confirm that its access ended. End it there.`,
      },
    ]);
    expect(await again(id)).toEqual(['done']);
    expect(await tasksOf(id)).toHaveLength(1);
  });

  it('asks once for a connection that was lost, whose credential the provider had refused already', async () => {
    const id = await onX(org_id, {
      state: 'lost',
      state_reason: 'X refused the token',
    });
    await disconnect(id);
    await queue();
    world.answer(() => Response.json({ error: 'invalid_token' }, { status: 401 }));
    expect(await work()).toEqual(['done']);
    expect(await credentialsOf(id)).toBe(0);
    expect(await loggedEnds(id)).toMatchObject([{ ended: false }]);
    expect(await tasksOf(id)).toHaveLength(1);
  });

  it('asks a person at once where the credential does not open any more', async () => {
    const row = await buildConnection(world.app.build, {
      org_id,
      provider: 'x',
      kind: 'network',
      state: 'healthy',
      external_id: 'closed',
    });
    await buildConnectionSecret(world.app.build, { org_id, connection_id: row.id });
    await disconnect(row.id);
    await queue();
    expect(await work()).toEqual(['done']);
    expect(world.asked).toEqual([]);
    expect(await credentialsOf(row.id)).toBe(0);
    expect(await tasksOf(row.id)).toHaveLength(1);
  });

  it('waits for no provider whose end leaves the access in place, and asks nobody', async () => {
    const id = await connectProvider(world.app, {
      org_id,
      provider: 'bluesky',
      credential: blueskyCredential,
      values: { external_id: mina.did, host: 'bsky.social', kind: 'network' },
    });
    // The person was told so before they confirmed the removal.
    expect(await disconnect(id)).toMatchObject({ ended_at_provider: false });
    await queue();
    world.answer(() => new Response('', { status: 503 }));
    expect(await work()).toEqual(['done']);
    expect(world.asked.some(({ url }) => url.includes('bsky.social'))).toBe(true);
    expect(await credentialsOf(id)).toBe(0);
    expect(await loggedEnds(id)).toMatchObject([{ ended: false }]);
    expect(await tasksOf(id)).toEqual([]);
  });

  it('deletes the credential and asks a person when it gives up on a fault of its own', async () => {
    // What is no credential of X: its adapter cannot read it.
    const id = await connectProvider(world.app, {
      org_id,
      provider: 'x',
      credential: { nonsense: 'yes' },
      values: { label: 'Broken', external_id: 'broken', kind: 'network' },
    });
    await disconnect(id);
    await queue();
    const ends = await work();
    for (const wait of waits) {
      expect(await credentialsOf(id)).toBe(1);
      await world.app.clock.advance(wait);
      ends.push(...(await work()));
    }
    expect(ends).toEqual([...waits.map(() => 'tried_again'), 'failed']);
    expect(world.asked).toEqual([]);
    expect(await credentialsOf(id)).toBe(0);
    expect(await loggedEnds(id)).toMatchObject([{ ended: false }]);
    expect(await tasksOf(id)).toMatchObject([{ title: 'End the access at X' }]);
  });

  it('says on the log that nobody was asked, where the organization has no product for the task', async () => {
    const { app } = world;
    const said: unknown[] = [];
    const log: Log = {
      debug() {},
      info() {},
      error() {},
      warn: (fields) => said.push(fields),
    };
    const worker = await createTestWorker(app, { log });
    try {
      // The first has no product, and its provider is down. The second has an archived one, and a fault ends its job.
      for (const [name, credential] of [
        ['Bare', undefined],
        ['Closed', { nonsense: 'yes' }],
      ] as const) {
        const { id } = await buildOrganization(app.build, { name });
        if (credential !== undefined) {
          await buildProduct(app.build, { org_id: id, key: 'old', state: 'archived' });
        }
        const connection_id =
          credential === undefined
            ? await onX(id)
            : await connectProvider(app, {
                org_id: id,
                provider: 'x',
                credential,
                values: { external_id: name, kind: 'network' },
              });
        await query("update connections set state = 'removed', removed_at = $2 where id = $1", [
          connection_id,
          app.clock.now(),
        ]);
        world.answer(() => new Response('', { status: 503 }));
        await worker.add(kind, { org_id: id, connection_id });
        const work = async () => {
          let isOver = false;
          const ends = worker.work().finally(() => {
            isOver = true;
          });
          for (let turn = 1; !isOver; turn += 1) {
            await new Promise((resolve) => setImmediate(resolve));
            if (turn % 300 === 0 && app.clock.waiting > 0) await app.clock.advance(1_000);
          }
          return outcomes(await ends, kind);
        };
        const ends = await work();
        for (const wait of waits) {
          await app.clock.advance(wait);
          ends.push(...(await work()));
        }
        expect(ends.at(-1)).toBe(credential === undefined ? 'done' : 'failed');
        expect(await credentialsOf(connection_id)).toBe(0);
        expect(await tasksOf(connection_id)).toEqual([]);
        const about = () =>
          said.filter((fields) => (fields as { connection_id?: string }).connection_id === connection_id);
        expect(about()).toMatchObject([{ org_id: id, connection_id, provider: 'x' }]);
        // A second run finds nothing to do, and says nothing.
        await worker.add(kind, { org_id: id, connection_id });
        expect(await work()).toEqual(['done']);
        expect(about()).toHaveLength(1);
      }
    } finally {
      await worker.close();
    }
  }, 60_000);

  it('touches no connection that is in use, or that another organization has', async () => {
    const id = await onX();
    expect(await again(id)).toEqual(['done']);
    expect(await again(id, tidewater.id)).toEqual(['done']);
    expect(world.asked).toEqual([]);
    expect(await credentialsOf(id)).toBe(1);
    expect(await world.app.find('connections', id)).toMatchObject({ state: 'healthy' });
  });
});

describe('connection.end_access and data.delete of the organization', () => {
  /** An organization that is about to go, with a connection that was removed as the operation leaves it. */
  async function leaving() {
    const { app } = world;
    const { id } = await buildOrganization(app.build, { name: 'Old Mill' });
    const connection_id = await onX(id);
    await query("update connections set state = 'removed', removed_at = $2 where id = $1", [
      connection_id,
      app.clock.now(),
    ]);
    const now = app.clock.now();
    await query('update sessions set signed_in_at = $1, last_used_at = $1, expires_at = $2', [
      now,
      new Date(now.getTime() + 30 * 24 * hour),
    ]);
    const asked = await app.staff.owner.call('customer.delete', { org_id: id, reason: 'They closed' });
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    const approval_id = asked.approval.id;
    const { fingerprint } = await app.staff.owner.ok('approval.get', { approval_id });
    await app.staff.owner.ok('approval.approve', { approval_id, fingerprint });
    const deleteIt = async () => outcomes(await world.workOn('data.delete'), 'data.delete');
    return {
      id,
      connection_id,
      deleteIt,
      isThere: async () => (await app.find('organizations', id)) != null,
    };
  }

  it('the job comes first: the deletion does not ask the provider again', async () => {
    const one = await leaving();
    expect(await again(one.connection_id, one.id)).toEqual(['done']);
    expect(revoked()).toHaveLength(2);
    expect(await one.deleteIt()).toEqual(['done']);
    expect(revoked()).toHaveLength(2);
    expect(await one.isThere()).toBe(false);
  });

  it('the deletion comes first: the job finds no organization, and nothing to ask', async () => {
    const one = await leaving();
    expect(await one.deleteIt()).toEqual(['done']);
    expect(revoked()).toHaveLength(2);
    expect(await one.isThere()).toBe(false);
    expect(await again(one.connection_id, one.id)).toEqual(['no_organization']);
    expect(revoked()).toHaveLength(2);
  });

  it('both wait for a provider that is down, and the one that gets the answer does it for both', async () => {
    const one = await leaving();
    world.answer(() => new Response('', { status: 503 }));
    expect(await again(one.connection_id, one.id)).toEqual(['tried_again']);
    expect(await one.deleteIt()).toEqual(['tried_again']);
    expect(await credentialsOf(one.connection_id)).toBe(1);
    world.answer(() => new Response(''));
    await world.app.clock.advance(minute);
    const ends = await world.workThrough();
    expect(outcomes(ends, 'data.delete')).toEqual(['done']);
    expect(['done', 'no_organization']).toContain(outcomes(ends, kind)[0]);
    expect(await one.isThere()).toBe(false);
  });
});
