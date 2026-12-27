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
import { classNoteKey, organizationNoteKey } from '../src/platform_upkeep_jobs/deletions.ts';
import { connectProvider } from '../src/testing.ts';
import { createWorld, day, hour, minute, outcomes, type World } from './platform_upkeep/world.ts';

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
/** What the operator starts after a restore. */
const reconcile = async () => {
  await world.worker.add('restore.reconcile');
  return outcomes(await world.workThrough(), 'restore.reconcile');
};

/** A session ends 14 days after its last use, and some tests move the clock past that. */
async function renewSessions(): Promise<void> {
  const now = world.app.clock.now();
  await query('update sessions set signed_in_at = $1, last_used_at = $1, expires_at = $2', [
    now,
    new Date(now.getTime() + 30 * day),
  ]);
}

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
  await renewSessions();
});

async function approved(name: 'org.data_delete' | 'org.delete', input: object): Promise<string> {
  const { app } = world;
  const answer = await app.as.owner.call(name, input as never);
  if (answer.status !== 'pending_approval') throw new Error(JSON.stringify(answer));
  await app.approve(answer.approval.id);
  expect(await app.runApproved(answer.approval.id)).toMatchObject({ status: 'ok' });
  return answer.approval.id;
}
/** What the job wrote of an approval, in the log of the organization or in that of the platform. */
const logged = async (approval_id: string) =>
  (
    await query(
      `select org_id, about_org_id, operation, outcome, details - 'approval_id' as details from audit_log
       where job_kind = 'data.delete' and details ->> 'approval_id' = $1 order by at, details ->> 'step' nulls last, id`,
      [approval_id],
    )
  ).map(({ org_id: own, about_org_id, ...row }) => ({ ...row, org: own, about: about_org_id }));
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

    // The owner reads what went and when, where every change of the organization is.
    const log = await logged(id);
    expect(log).toEqual([
      {
        operation: 'org.data_delete',
        outcome: 'ok',
        org: org_id,
        about: null,
        details: { step: 'deleted', data_class: 'recordings', rows: 1, files: 1, not_reached: 0 },
      },
    ]);
    const shown = await world.app.as.owner.ok('org.audit_list', { operation: 'org.data_delete' });
    expect(shown.items.find(({ caller }) => caller.job_kind === 'data.delete')).toMatchObject({
      outcome: 'ok',
      at: world.app.clock.now().toISOString(),
      details: { data_class: 'recordings', rows: 1 },
    });

    // A second run finds nothing, and writes no second note and no second row.
    expect(await again(id)).toEqual(['done']);
    expect(await logged(id)).toEqual(log);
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

  it('goes on every day for two weeks, and then tells the owner that it failed, who may have it tried again', async () => {
    const one = await recording();
    await world.app.clock.advance(1_000);
    const id = await approved('org.data_delete', { data_class: 'recordings' });
    const waits = [minute, 5 * minute, 30 * minute, 2 * hour, ...Array.from({ length: 14 }, () => day)];
    world.app.fakes.files.fail();
    const ends = outcomes(await world.workOn('data.delete'), 'data.delete');
    for (const wait of waits) {
      expect(await logged(id)).toEqual([]);
      await world.app.clock.advance(wait);
      world.app.fakes.files.fail();
      ends.push(...outcomes(await world.workThrough(), 'data.delete'));
    }
    expect(ends).toEqual([...waits.map(() => 'tried_again'), 'failed']);
    const failed = { operation: 'org.data_delete', outcome: 'failed', org: org_id };
    expect(await logged(id)).toMatchObject([
      { ...failed, details: { step: 'failed', data_class: 'recordings' } },
    ]);
    expect(await world.app.find('recordings', one.id)).toMatchObject({ state: 'stored' });
    await world.worker.pool.query('delete from graphile_worker._private_jobs');
    await world.app.clock.advance(minute);
    expect(await again(id)).toEqual(['done']);
    expect(await world.app.find('recordings', one.id)).toMatchObject({ state: 'deleted' });
    expect((await logged(id)).map(({ outcome }) => outcome)).toEqual(['failed', 'ok']);
  }, 30_000);

  it('waits while a sequence writes to the leads, and keeps the do-not-contact list', async () => {
    const { build } = world.app;
    const product = await buildProduct(build, { org_id });
    const lead = await buildLead(build, { org_id, product_id: product.id });
    const stop = await buildSuppression(build, { org_id });
    await world.app.clock.advance(1_000);
    const id = await approved('org.data_delete', { data_class: 'leads' });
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
    // Said once, however often it looks.
    await world.app.clock.advance(10 * minute);
    expect(outcomes(await world.workThrough(), 'data.delete')).toEqual(['waits']);
    expect(await logged(id)).toEqual([
      {
        operation: 'org.data_delete',
        outcome: 'refused',
        org: org_id,
        about: null,
        details: {
          step: 'waits',
          waits_for: 'sequence',
          why: expect.stringContaining('"To buyers" is running'),
        },
      },
    ]);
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
    expect(await reconcile()).toEqual(['done']);
    expect(await world.app.find('leads', back.id)).toBeUndefined();
    expect(await world.app.find('leads', since.id)).toBeDefined();
    expect(await reconcile()).toEqual(['done']);
    expect(await world.app.find('leads', since.id)).toBeDefined();
  });
});

describe('what ends outside before an organization goes', () => {
  const xCredential = (name: string) => ({
    client_id: 'the-client',
    client_secret: 'the-secret',
    access_token: `access-of-${name}`,
    refresh_token: `refresh-of-${name}`,
  });
  const customer = 'cus_mill';
  const paid = {
    next_invoice: { on: '2027-02-01', amount_cents: 4900, currency: 'USD' },
    period_ends_on: '2027-01-31',
    ends_with_period: false,
    needs_card: false,
  };
  const ending = { ...paid, next_invoice: null, ends_with_period: true };
  const nothing = { next_invoice: null, period_ends_on: null, ends_with_period: false, needs_card: false };
  const payments = () =>
    world.asked
      .filter(({ url }) => url.startsWith('https://api.nimerpay.com/'))
      .map(({ method, url }) => `${method} ${new URL(url).pathname}`);
  const subscription = `/v1/customers/${customer}/subscription`;
  const revoked = () =>
    world.asked.filter(({ url }) => url.includes('/oauth2/revoke')).map(({ body }) => body);

  beforeAll(async () => {
    await renewSessions();
    const [connector] = await query("select id from provider_apps where provider = 'nimerpay'");
    await world.app.staff.owner.ok('connector.key_set', {
      connector_id: connector.id,
      credential: { api_key: 'the-payment-key', api_host: 'api.nimerpay.com' },
    });
  });

  /** An organization of its own, whose deletion the platform asked for and approved. */
  async function mill(values: { billing_ref?: string; billing_change?: string } = {}) {
    const { app } = world;
    const { id } = await buildOrganization(app.build, { name: 'Old Mill' });
    await query('update organizations set billing_ref = $2, billing_change = $3::jsonb where id = $1', [
      id,
      values.billing_ref ?? null,
      values.billing_change ?? null,
    ]);
    const approve = async () => {
      const asked = await app.staff.owner.call('customer.delete', { org_id: id, reason: 'They closed' });
      if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
      const approval_id = asked.approval.id;
      const { fingerprint } = await app.staff.owner.ok('approval.get', { approval_id });
      await app.staff.owner.ok('approval.approve', { approval_id, fingerprint });
      return approval_id;
    };
    const isThere = async () => (await app.find('organizations', id)) !== undefined;
    const x = (name: string) =>
      connectProvider(app, {
        org_id: id,
        provider: 'x',
        credential: xCredential(name),
        values: { external_id: name },
      });
    return { id, approve, isThere, x };
  }
  const credentialsOf = async (connection_id: string) =>
    (await query('select 1 from connection_secrets where connection_id = $1', [connection_id])).length;
  const work = async () => outcomes(await world.workThrough(), 'data.delete');

  it('ends the paid plan with the approval as the key, and only then deletes', async () => {
    const one = await mill({ billing_ref: customer });
    const approval_id = await one.approve();
    world.answer(async ({ method }) => {
      expect(await one.isThere(), 'the organization is there while the provider is asked').toBe(true);
      return Response.json(method === 'DELETE' ? ending : paid);
    });
    expect(outcomes(await world.workOn('data.delete'), 'data.delete')).toEqual(['done']);
    expect(payments()).toEqual([`GET ${subscription}`, `DELETE ${subscription}`]);
    expect(await one.isThere()).toBe(false);
    expect(await logged(approval_id)).toMatchObject([{ outcome: 'ok', about: one.id }]);
  });

  it.each<[string, string | undefined, () => Response, string[]]>([
    ['never paid', undefined, () => Response.json(paid), []],
    ['pays for nothing any more', customer, () => Response.json(nothing), [`GET ${subscription}`]],
    ['ended its plan itself', customer, () => Response.json(ending), [`GET ${subscription}`]],
    [
      'the provider does not know',
      customer,
      () => Response.json({ error: { code: 'no_customer' } }, { status: 404 }),
      [`GET ${subscription}`],
    ],
  ])('ends no plan of one that %s', async (_, billing_ref, answer, asked) => {
    const one = await mill(billing_ref === undefined ? {} : { billing_ref });
    await one.approve();
    world.answer(answer);
    expect(outcomes(await world.workOn('data.delete'), 'data.delete')).toEqual(['done']);
    expect(payments()).toEqual(asked);
    expect(await one.isThere()).toBe(false);
  });

  it('stays whole until the payment provider has answered, and then gives the other providers all their tries', async () => {
    const one = await mill({ billing_ref: customer });
    await one.x('one');
    const approval_id = await one.approve();
    world.answer(() => new Response('', { status: 503 }));
    expect(outcomes(await world.workOn('data.delete'), 'data.delete')).toEqual(['tried_again']);
    for (const wait of [minute, 5 * minute, 30 * minute, 2 * hour, day]) {
      await world.app.clock.advance(wait);
      expect(await work()).toEqual(['tried_again']);
    }
    expect(await one.isThere()).toBe(true);
    expect(revoked()).toEqual([]);
    expect(noted(organizationNoteKey(one.id))).toBeNull();
    world.answer(({ url, method }) =>
      url.includes('nimerpay')
        ? Response.json(method === 'DELETE' ? ending : paid)
        : new Response('', { status: 503 }),
    );
    await world.app.clock.advance(day);
    expect(await work()).toEqual(['waits', 'tried_again']);
    world.answer(({ url }) => (url.includes('nimerpay') ? Response.json(ending) : new Response('')));
    await world.app.clock.advance(minute);
    expect(await work()).toEqual(['done']);
    expect(revoked()).toEqual(['token=refresh-of-one', 'token=access-of-one']);
    expect(await one.isThere()).toBe(false);
    expect(await logged(approval_id)).toMatchObject([{ details: {} }]);
  }, 30_000);

  it('waits for a change of the plan that is on its way, and for a provider that asks for a wait', async () => {
    const one = await mill({ billing_change: JSON.stringify({ state: 'waiting' }) });
    const approval_id = await one.approve();
    expect(outcomes(await world.workOn('data.delete'), 'data.delete')).toEqual(['waits']);
    expect(payments()).toEqual([]);
    await query('update organizations set billing_change = null, billing_ref = $2 where id = $1', [
      one.id,
      customer,
    ]);
    world.answer(() => new Response('', { status: 429, headers: { 'retry-after': '1800' } }));
    await world.app.clock.advance(10 * minute);
    expect(await work()).toEqual(['waits']);
    expect(await one.isThere()).toBe(true);
    // The platform asked for it, so the platform reads it, and not the customer.
    const waits = { operation: 'customer.delete', outcome: 'refused', org: null, about: one.id };
    expect(await logged(approval_id)).toMatchObject([
      { ...waits, details: { step: 'waits', waits_for: 'billing_change' } },
      { ...waits, details: { step: 'waits', waits_for: 'payment_provider' } },
    ]);
    world.answer(({ method }) => Response.json(method === 'DELETE' ? ending : paid));
    await world.app.clock.advance(31 * minute);
    expect(await work()).toEqual(['done']);
    expect(await one.isThere()).toBe(false);
  });

  it('ends the access of a connection that was disconnected a moment ago too', async () => {
    const one = await mill();
    // As `connection.disconnect` leaves it until its own job has run.
    const removed = await one.x('removed');
    await query("update connections set state = 'removed', removed_at = $2 where id = $1", [
      removed,
      world.app.clock.now(),
    ]);
    await one.x('healthy');
    await one.approve();
    world.answer(() => new Response(''));
    expect(outcomes(await world.workOn('data.delete'), 'data.delete')).toEqual(['done']);
    expect(revoked().sort()).toEqual([
      'token=access-of-healthy',
      'token=access-of-removed',
      'token=refresh-of-healthy',
      'token=refresh-of-removed',
    ]);
    expect(await one.isThere()).toBe(false);
  });

  it('asks a provider that is down for four tries, no other twice, and writes down what stays', async () => {
    const one = await mill();
    const ended = await one.x('up');
    const down = await one.x('down');
    const approval_id = await one.approve();
    world.answer(({ body }) => new Response('', { status: String(body).endsWith('-of-up') ? 200 : 503 }));
    expect(outcomes(await world.workOn('data.delete'), 'data.delete')).toEqual(['tried_again']);
    expect(await credentialsOf(ended)).toBe(0);
    expect(await credentialsOf(down)).toBe(1);
    for (const wait of [minute, 5 * minute]) {
      await world.app.clock.advance(wait);
      expect(await work()).toEqual(['tried_again']);
    }
    expect(await one.isThere()).toBe(true);
    await world.app.clock.advance(30 * minute);
    expect(await work()).toEqual(['done']);
    expect(await one.isThere()).toBe(false);
    expect(revoked().filter((body) => String(body).endsWith('-of-up'))).toHaveLength(2);
    expect(await logged(approval_id)).toMatchObject([
      {
        operation: 'customer.delete',
        org: null,
        about: one.id,
        details: { step: 'access_stays', access_stays: 1, providers: ['x'] },
      },
      { operation: 'customer.delete', details: {} },
    ]);
  }, 30_000);

  it('says that a connection is lost whose access was ended for a deletion that failed', async () => {
    const one = await mill();
    const connection_id = await one.x('one');
    const approval_id = await one.approve();
    world.answer(() => new Response(''));
    const notDone = () => world.app.fakes.files.fail();
    const waits = [minute, 5 * minute, 30 * minute, 2 * hour, ...Array.from({ length: 14 }, () => day)];
    notDone();
    expect(outcomes(await world.workOn('data.delete'), 'data.delete')).toEqual(['tried_again']);
    const row = () => world.app.find('connections', connection_id);
    expect(await credentialsOf(connection_id)).toBe(0);
    // Nobody is told of a loss while the organization is still about to go, and no check fails for it.
    expect(await row()).toMatchObject({ state: 'healthy' });
    expect((await row())?.next_check_at?.getTime()).toBeGreaterThan(
      world.app.clock.now().getTime() + 14 * day,
    );
    const ends: string[] = [];
    for (const wait of waits) {
      await world.app.clock.advance(wait);
      notDone();
      ends.push(...(await work()));
    }
    expect(ends.at(-1)).toBe('failed');
    expect(revoked()).toHaveLength(2);
    expect(await one.isThere()).toBe(true);
    expect(await row()).toMatchObject({
      state: 'lost',
      state_reason: expect.stringContaining('to delete the organization'),
    });
    expect(await logged(approval_id)).toMatchObject([
      { outcome: 'failed', org: null, about: one.id, details: { step: 'failed' } },
    ]);
  }, 30_000);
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
    await query('delete from connections where id = $1', [ours.id]);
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
    // One provider ends the access. The other can end only a part of it, so nothing waits for its answer.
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
    expect(await logged(id)).toMatchObject([
      {
        org: null,
        about: org_id,
        details: { step: 'access_stays', access_stays: 1, providers: ['bluesky'] },
      },
      { org: null, about: org_id, operation: 'org.delete', outcome: 'ok' },
    ]);
    // The runner finds no organization, and there is nothing left to do.
    expect(await again(id)).toEqual(['no_organization']);

    // A backup of the night before has the organization back.
    await query(`insert into organizations (id, name) values ($1, 'Codonic')`, [org_id]);
    expect(await reconcile()).toEqual(['done']);
    expect(await app.find('organizations', org_id)).toBeUndefined();
    expect(await reconcile()).toEqual(['done']);
  });
});
