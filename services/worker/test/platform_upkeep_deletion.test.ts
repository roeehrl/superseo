/** An approved deletion, from the yes to the last file, and what a restored database deletes again. */
import { codonic, people } from '@superseo/api/testing';
import {
  buildBrowserProfile,
  buildBrowserSession,
  buildConnection,
  buildRecording,
  buildRunner,
} from '@superseo/testing/builders/connections_browser';
import { buildApproval } from '@superseo/testing/builders/draft';
import {
  buildLead,
  buildMailbox,
  buildSequence,
  buildSuppression,
} from '@superseo/testing/builders/outreach';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildOrganization } from '@superseo/testing/builders/tenancy';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  credential as blueskyCredential,
  mina,
} from '../../../packages/connectors/test/bluesky.recordings.ts';
import { createJobContext } from '../src/context.ts';
import { classNoteKey, organizationNoteKey, repeatDeletions } from '../src/platform_upkeep_jobs/deletions.ts';
import { connectProvider } from '../src/testing.ts';
import { createWorld, minute, outcomes, type World } from './platform_upkeep/world.ts';

const org_id = codonic.id;
let world: World;
const query = async (text: string, values: unknown[] = []) =>
  (await world.app.database.pool('superseo_owner').query(text, values)).rows;
const put = (key: string) =>
  world.app.fakes.files.files.put({ key, body: Buffer.from('bytes'), content_type: 'text/plain' });
const isThere = (key: string) => world.app.fakes.files.kept.has(key);
const noted = (key: string) => {
  const file = world.worker.backups.kept.get(key);
  return file === undefined ? null : JSON.parse(file.body.toString('utf8'));
};
const context = () =>
  createJobContext(world.worker.worker.services, {
    kind: 'restore.reconcile',
    jobId: '1',
    attempt: 1,
    signal: new AbortController().signal,
  });

beforeAll(async () => {
  world = await createWorld();
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.worker.pool.query('delete from graphile_worker._private_jobs');
  world.answer(() => Response.json({}));
  // What is made in a test is there before it is asked for.
  await world.app.clock.advance(1_000);
  // To delete an organization, a person has just signed in.
  await query('update sessions set signed_in_at = $1', [world.app.clock.now()]);
});

async function approved(name: 'org.data_delete' | 'org.delete', input: object): Promise<string> {
  const { app } = world;
  const answer = await app.as.owner.call(name, input as never);
  if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
  await app.approve(answer.approval.id);
  expect(await app.runApproved(answer.approval.id)).toMatchObject({ status: 'ok' });
  return answer.approval.id;
}
const again = async (approval_id: string, of = org_id) => {
  await world.worker.add('data.delete', { org_id: of, approval_id });
  return outcomes(await world.workThrough(), 'data.delete');
};

describe('data.delete of a class', () => {
  const recording = async () => {
    const { build, clock } = world.app;
    const session = await buildBrowserSession(build, { org_id });
    const file_key = `org/${org_id}/recording/${session.id}`;
    await put(file_key);
    const row = await buildRecording(build, {
      org_id,
      session_id: session.id,
      state: 'stored',
      place: 'cloud',
      file_key,
      size_bytes: 5,
      ended_at: clock.now(),
      kept_until: new Date(clock.now().getTime() + 86_400_000),
      created_at: clock.now(),
    });
    return { id: row.id, file_key };
  };

  it('removes the files and the rows that were there when it was asked for, and notes it beside the backups', async () => {
    const one = await recording();
    await world.app.clock.advance(1_000);
    const id = await approved('org.data_delete', { data_class: 'recordings' });
    await world.app.clock.advance(1_000);
    const later = await recording();
    expect(isThere(one.file_key)).toBe(true);
    expect(await world.workOn('data.delete')).toMatchObject([{ kind: 'data.delete', outcome: 'done' }]);
    expect(isThere(one.file_key)).toBe(false);
    expect(await world.app.find('recordings', one.id)).toMatchObject({ state: 'deleted', file_key: null });
    expect(isThere(later.file_key)).toBe(true);
    expect(await world.app.find('recordings', later.id)).toMatchObject({ state: 'stored' });
    const asked = await world.app.find('approvals', id);
    expect(noted(classNoteKey(org_id, 'recordings', 1))).toEqual({
      deletes: 'data_class',
      org_id,
      approval_id: id,
      data_class: 'recordings',
      made_until: asked?.created_at.toISOString(),
      noted_at: world.app.clock.now().toISOString(),
    });

    // A second run finds nothing, and writes no second note.
    expect(await again(id)).toEqual(['done']);
    expect(await world.app.find('recordings', later.id)).toMatchObject({ state: 'stored' });
    expect(noted(classNoteKey(org_id, 'recordings', 2))).toBeNull();

    // The next deletion of the same class has a note of its own.
    await world.app.clock.advance(1_000);
    const next = await approved('org.data_delete', { data_class: 'recordings' });
    await world.workOn('data.delete');
    expect(isThere(later.file_key)).toBe(false);
    expect(noted(classNoteKey(org_id, 'recordings', 1))).toMatchObject({ approval_id: id });
    expect(noted(classNoteKey(org_id, 'recordings', 2))).toMatchObject({ approval_id: next });
  });

  it('is taken up by the next try where the file store did not answer', async () => {
    const one = await recording();
    await world.app.clock.advance(1_000);
    await approved('org.data_delete', { data_class: 'recordings' });
    world.app.fakes.files.fail();
    expect(outcomes(await world.workOn('data.delete'), 'data.delete')).toEqual(['tried_again']);
    expect(await world.app.find('recordings', one.id)).toMatchObject({ state: 'stored' });
    await world.app.clock.advance(minute);
    expect(outcomes(await world.workThrough(), 'data.delete')).toEqual(['done']);
    expect(isThere(one.file_key)).toBe(false);
    expect(await world.app.find('recordings', one.id)).toMatchObject({ state: 'deleted' });
  });

  it('waits while a sequence writes to the leads, and keeps the do-not-contact list', async () => {
    const { build } = world.app;
    const product = await buildProduct(build, { org_id });
    const lead = await buildLead(build, { org_id, product_id: product.id });
    const stop = await buildSuppression(build, { org_id });
    await world.app.clock.advance(1_000);
    await approved('org.data_delete', { data_class: 'leads' });
    const connection = await buildConnection(build, { org_id });
    const mailbox = await buildMailbox(build, {
      org_id,
      owner_member_id: people.dana.membershipId,
      connection_id: connection.id,
    });
    const sequence = await buildSequence(build, {
      org_id,
      product_id: product.id,
      name: 'To buyers',
      state: 'running',
      mailbox_id: mailbox.id,
      approval_id: (await buildApproval(build, { org_id })).id,
    });
    expect(outcomes(await world.workOn('data.delete'), 'data.delete')).toEqual(['waits']);
    expect(await world.app.find('leads', lead.id)).toBeDefined();
    expect(noted(classNoteKey(org_id, 'leads', 1))).toBeNull();
    const [job] = await world.worker.queued('data.delete');
    expect(job).toMatchObject({ attempts: 0 });
    await query('delete from sequences where id = $1', [sequence.id]);
    await world.app.clock.advance(10 * minute);
    expect(outcomes(await world.workThrough(), 'data.delete')).toEqual(['done']);
    expect(await world.app.find('leads', lead.id)).toBeUndefined();
    expect(await world.app.find('suppression', stop.id)).toBeDefined();
  });

  it('does nothing without an approval that was given and used', async () => {
    const one = await recording();
    await world.app.clock.advance(1_000);
    const answer = await world.app.as.owner.call('org.data_delete', { data_class: 'recordings' });
    if (answer.status !== 'pending_approval') throw new Error('It did not wait');
    expect(await again(answer.approval.id)).toEqual(['done']);
    expect(await again(world.app.main.api.ids.next())).toEqual(['done']);
    expect(isThere(one.file_key)).toBe(true);
    expect(await world.app.find('recordings', one.id)).toMatchObject({ state: 'stored' });
  });
});

describe('after a restore', () => {
  it('deletes the rows again that the backup still had, and nothing newer', async () => {
    const { build, clock } = world.app;
    const product = await buildProduct(build, { org_id });
    await buildLead(build, { org_id, product_id: product.id });
    await clock.advance(1_000);
    await approved('org.data_delete', { data_class: 'leads' });
    const before = clock.now();
    await world.workOn('data.delete');
    // The restored database has the lead of then again. It was given another since.
    const back = await buildLead(build, {
      org_id,
      product_id: product.id,
      created_at: new Date(before.getTime() - minute),
    });
    await clock.advance(1_000);
    const since = await buildLead(build, { org_id, product_id: product.id, created_at: clock.now() });
    const done = await repeatDeletions(context());
    expect(done.organizations).toBe(0);
    expect(done.rows).toBeGreaterThan(0);
    expect(await world.app.find('leads', back.id)).toBeUndefined();
    expect(await world.app.find('leads', since.id)).toBeDefined();
    expect(await repeatDeletions(context())).toEqual({ organizations: 0, rows: 0 });
  });
});

describe('data.delete of an organization', () => {
  it('is asked for by the platform too, and an app that another organization shares stays', async () => {
    const { app } = world;
    const { id: mill } = await buildOrganization(app.build, { name: 'Old Mill' });
    const shared = { provider: 'github', external_id: '4711', state: 'healthy' } as const;
    await buildConnection(app.build, { org_id: mill, ...shared });
    const ours = await buildConnection(app.build, { org_id, ...shared });
    const answer = await app.staff.owner.call('customer.delete', { org_id: mill, reason: 'They closed' });
    if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
    const { id } = answer.approval;
    // Before the yes there is nothing to carry out.
    expect(await again(id, mill)).toEqual(['done']);
    expect(await app.find('organizations', mill)).toBeDefined();
    const page = await app.staff.owner.ok('approval.get', { approval_id: id });
    await app.staff.owner.ok('approval.approve', {
      approval_id: id,
      fingerprint: page.fingerprint,
    });
    expect(outcomes(await world.workOn('data.delete'), 'data.delete')).toEqual(['done']);
    expect(await app.find('organizations', mill)).toBeUndefined();
    expect(await app.find('connections', ours.id)).toMatchObject({ state: 'healthy' });
    expect(world.asked).toEqual([]);
    expect(noted(organizationNoteKey(mill))).toMatchObject({ operation: 'customer.delete', approval_id: id });
    const [line] = (await app.audit('customer.delete')).filter(
      (entry) => entry.about_org_id === mill && entry.job_kind === 'data.delete',
    );
    expect(line).toMatchObject({ outcome: 'ok', details: { approval_id: id } });
  });

  it('ends the access at the providers, removes files and rows, and may run again', async () => {
    const { app } = world;
    const { build } = app;
    const own = `org/${org_id}/capture/one`;
    await put(own);
    const runner = await buildRunner(build, { org_id, state: 'enrolled' });
    const venue = await buildVenue(build);
    const account = await buildAccount(build, { org_id, venue_id: venue.id });
    const profile = await buildBrowserProfile(build, {
      org_id,
      account_id: account.id,
      place: 'runner',
      runner_id: runner.id,
    });
    await connectProvider(app, {
      org_id,
      provider: 'x',
      credential: {
        client_id: 'the-client',
        client_secret: 'the-secret',
        access_token: 'the-access-token',
        refresh_token: 'the-refresh-token',
      },
      values: { external_id: '100' },
    });
    await connectProvider(app, {
      org_id,
      provider: 'bluesky',
      credential: blueskyCredential,
      values: { external_id: mina.did, host: 'bsky.social' },
    });
    const id = await approved('org.delete', {});
    // One provider ends the access, and one does not answer, which holds up nothing.
    world.answer(({ url }) => new Response('', { status: url.includes('/oauth2/revoke') ? 200 : 503 }));
    const told: unknown[] = [];
    // The way to the runners, of which the fake of the browser has none.
    Object.assign(app.fakes.ports.browser, {
      sealing_keys: [],
      tellRunner: async (_: unknown, runner_id: string, message: unknown) => {
        told.push({ runner_id, message });
        return true;
      },
    });
    expect(outcomes(await world.workOn('data.delete'), 'data.delete')).toEqual(['done']);
    expect(told).toEqual([
      { runner_id: runner.id, message: { kind: 'profile_reset', profile_id: profile.id } },
    ]);
    const ended = world.asked.filter(({ url }) => url.includes('/oauth2/revoke'));
    expect(ended.map(({ body }) => body)).toEqual(['token=the-refresh-token', 'token=the-access-token']);
    expect(world.asked.some(({ url }) => url.includes('bsky.social'))).toBe(true);
    expect(await app.find('organizations', org_id)).toBeUndefined();
    expect(isThere(own)).toBe(false);
    expect(await query('select 1 from connections where org_id = $1', [org_id])).toEqual([]);
    expect(noted(organizationNoteKey(org_id))).toMatchObject({ operation: 'org.delete', approval_id: id });
    // The runner finds no organization, and there is nothing left to do.
    expect(await again(id)).toEqual(['no_organization']);

    // A backup of the night before has the organization back.
    await query(`insert into organizations (id, name) values ($1, 'Codonic')`, [org_id]);
    expect(await repeatDeletions(context())).toMatchObject({ organizations: 1 });
    expect(await app.find('organizations', org_id)).toBeUndefined();
    expect(await repeatDeletions(context())).toEqual({ organizations: 0, rows: 0 });
  });
});
