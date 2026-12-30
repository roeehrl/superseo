import { randomUUID } from 'node:crypto';
import { createFakePorts } from '@superseo/testing/world';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { jobCaller, orgId } from '../machines/world.fixture.ts';
import {
  computeRunway,
  createRunwayConsumer,
  type Runway,
  readRunway,
  runwayDays,
  runwayJob,
  runwayMovers,
} from './index.ts';
import {
  buildSample,
  campaignId,
  createWorld,
  day,
  idOf,
  mailboxId,
  products,
  standing,
  venues,
  type World,
} from './sample.fixture.ts';

const hard = { outbound: true, agents: true, mcp: true };
let world: World;
beforeAll(async () => {
  world = await createWorld();
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.reset();
  world.clock.set(new Date('2027-01-12T09:00:00Z'));
  // The product that the world keeps, without what an earlier test worked out for it.
  await world.query("update products set streams = '[]', first_stop = null, first_stop_at = null");
  await buildSample(world);
});

const job = jobCaller('runway.compute');
async function compute(): Promise<Runway> {
  return world.as(job, 'runway.compute', async (call) => {
    await computeRunway(call, hard);
    return readRunway(call.trx, orgId);
  });
}
const dayOf = (at: Date | string | null) => (at === null ? null : new Date(at).toISOString().slice(0, 10));
const product = (runway: Runway, id: string) => {
  const found = runway.products.find(({ product_id }) => product_id === id);
  if (found === undefined) throw new Error('No such product');
  return found;
};
const stream = (runway: Runway, id: string, name: string) => {
  const found = product(runway, id).streams.find((entry) => entry.name === name);
  if (found === undefined) throw new Error(`No stream ${name}`);
  return found;
};
const lows = async () =>
  (
    await world.query<{ stream: string }>(
      `select params ->> 'stream' as stream from events where name = 'runway.low' order by number`,
    )
  ).map((row) => row.stream);
const set = (table: string, id: string, column: string, value: unknown) =>
  world.query(`update ${table} set ${column} = $2 where id = $1`, [id, value]);

describe('the sample organization', () => {
  it('runs alone until 1 February, and stops first on 14 January', async () => {
    const runway = await compute();
    expect(dayOf(product(runway, products.mrfix).runs_alone_until)).toBe('2027-01-14');
    expect(dayOf(product(runway, products.pad).runs_alone_until)).toBe('2027-02-01');
    expect(dayOf(product(runway, products.hopsesh).runs_alone_until)).toBe('2027-02-01');
    expect(dayOf(runway.runs_alone_until)).toBe('2027-02-01');
    expect(dayOf(runway.first_stop_at)).toBe('2027-01-14');
    expect(runway.first_stop).toMatchObject({
      name: 'email outreach',
      why: 'approvals_run_out',
      product_id: products.mrfix,
      operation: 'standing.give',
      record: { kind: 'standing_approval', id: standing.email },
    });
    for (const { runs_alone_until, first_stop_at } of runway.products) {
      expect(first_stop_at).toEqual(runs_alone_until);
    }
  });

  it('lists what has stopped, with who it waits for, and no date', async () => {
    const runway = await compute();
    expect(stream(runway, products.hopsesh, 'posts and replies on Mastodon')).toMatchObject({
      stopped: true,
      until: null,
      why: 'standing_approval_paused',
      waits_for: 'Dana Reyes',
      move: { operation: 'standing.resume' },
    });
    expect(stream(runway, products.hopsesh, 'posts and replies on Bluesky').stopped).toBe(false);
    expect(product(runway, products.pad).streams.map(({ name }) => name)).toEqual([
      'posts and replies on X',
      'replies to store reviews on Google Play',
    ]);
    // Wave two waits beside wave one, which goes on.
    expect(stream(runway, products.mrfix, 'email outreach').held).toMatchObject([
      { why: 'waits_for_yes', move: { operation: 'approval.give' } },
    ]);
  });

  it('has another first stop once the proposed standing approval is given', async () => {
    await compute();
    await world.query(
      `update standing_approvals set state = 'active', given_by = $2, given_at = $3, starts_at = $3
       where id = $1`,
      [standing.email, idOf('membership'), world.at(0)],
    );
    const runway = await compute();
    expect(dayOf(product(runway, products.mrfix).runs_alone_until)).toBe('2027-02-08');
    expect(dayOf(runway.first_stop_at)).toBe('2027-02-01');
    expect(dayOf(runway.runs_alone_until)).toBe('2027-02-08');
  });

  it('keeps whole days for each product and for the organization', async () => {
    await compute();
    const days = await world.as(job, 'metric.ops_snapshot', ({ trx, clock }) =>
      runwayDays(trx, orgId, clock.now()),
    );
    expect(new Map(days.map((row) => [row.product_id, row.days]))).toEqual(
      new Map([
        [null, 20],
        [products.mrfix, 2],
        [products.pad, 20],
        [products.hopsesh, 20],
      ]),
    );
  });
});

describe('what moves a date, from the rows', () => {
  it('counts a connection that is known to lapse', async () => {
    await world.query('update connections set renews_itself = false, access_ends_at = $2 where id = $1', [
      idOf('connection play'),
      world.at(5 * day),
    ]);
    const pad = product(await compute(), products.pad);
    expect(dayOf(pad.runs_alone_until)).toBe('2027-01-17');
    expect(pad.first_stop).toMatchObject({ why: 'sign_in_lapses', operation: 'connection.reconnect' });
  });

  it('counts a non-renewable grant_ends_at even when access_ends_at renews itself', async () => {
    await world.query(
      'update connections set renews_itself = true, access_ends_at = $2, grant_ends_at = $3 where id = $1',
      [idOf('connection play'), world.at(3_600_000), world.at(10 * day)],
    );
    const pad = product(await compute(), products.pad);
    expect(dayOf(pad.runs_alone_until)).toBe('2027-01-22');
    expect(pad.first_stop).toMatchObject({ why: 'sign_in_lapses', operation: 'connection.reconnect' });
  });

  it('surfaces overdue running store experiments with pending read tasks on listing_changes', async () => {
    const exp = await world.insert('store_experiments', {
      product_id: products.pad,
      store: 'google_play',
      element: 'description',
      state: 'running',
      started_at: world.at(-15 * day),
      read_after: '2027-01-11',
    });
    await world.insert('tasks', {
      product_id: products.pad,
      kind: 'stores.experiment_read',
      engine: 'stores',
      route: 'by_hand',
      venue_id: venues.play,
      record_kind: 'store_experiment',
      record_id: exp,
      due_date: '2027-01-11',
      state: 'needs_person',
      queue_group: 'post_by_hand',
    });
    const pad = product(await compute(), products.pad);
    expect(pad.streams.find((entry) => entry.work === 'listing_changes')).toMatchObject({
      stopped: true,
      why: 'decision_waits',
      move: { operation: 'task.complete' },
    });
  });

  it('stops with a provider that is switched off, and with a connection that was taken away', async () => {
    const play = idOf('connection play');
    const [{ provider } = { provider: '' }] = await world.query<{ provider: string }>(
      'select provider from connections where id = $1',
      [play],
    );
    const app = await world.insert('provider_apps', { provider, name: 'The app', is_enabled: false });
    const stopped = async () =>
      product(await compute(), products.pad).streams.find(({ why }) => why?.startsWith('connection'));
    expect(await stopped()).toMatchObject({
      stopped: true,
      why: 'connection_paused',
      move: { operation: null },
    });
    await set('provider_apps', app, 'is_enabled', true);
    expect(await stopped()).toBeUndefined();
    await world.query("update connections set state = 'removed', removed_at = $2 where id = $1", [
      play,
      world.at(0),
    ]);
    expect(await stopped()).toMatchObject({
      why: 'connection_lost',
      move: { operation: 'connection.connect' },
    });
  });

  it('counts a consent of the mailbox, and stops with the mailbox', async () => {
    await set('mailboxes', mailboxId, 'consent_expires_at', world.at(day));
    expect(product(await compute(), products.mrfix).first_stop?.why).toBe('sign_in_lapses');
    await set('mailboxes', mailboxId, 'state', 'paused_itself');
    const mrfix = product(await compute(), products.mrfix);
    expect(mrfix.runs_alone_until).toBeNull();
    expect(mrfix.first_stop).toBeNull();
    expect(mrfix.streams).toMatchObject([{ stopped: true, why: 'mailbox_paused', waits_for: 'Dana Reyes' }]);
  });

  it('counts a budget that runs out before the month does', async () => {
    // 6 dollars in 10 days are spent, and 3 are left.
    await world.query('update budgets set amount_micros = 9000000');
    const pad = product(await compute(), products.pad);
    expect(pad.first_stop?.why).toBe('budget_runs_out');
    expect(dayOf(pad.runs_alone_until)).toBe('2027-01-17');
  });

  it('counts a sign-in in the browser, unless the platform may enter its code', async () => {
    const account = idOf('account x');
    await world.query(
      `update standing_approvals set kind = 'browser_post', route = 'browser' where id = $1`,
      [standing.x],
    );
    await world.insert('browser_profiles', {
      account_id: account,
      place: 'cloud',
      runner_id: null,
      state: 'ready',
      signed_in_at: world.at(-day),
      file_key: 'profile',
      wrapped_key: Buffer.alloc(32),
      sign_in_ends_at: world.at(4 * day),
    });
    // "Let the platform post here as me" is off.
    expect(product(await compute(), products.pad).streams[0]).toMatchObject({ stopped: true });
    await world.insert('org_venue_overrides', {
      venue_id: venues.x,
      autopost: JSON.stringify({ [account]: { by: idOf('membership'), at: world.at(0) } }),
      paused_at: null,
      text_tier: null,
    });
    expect(product(await compute(), products.pad).first_stop).toMatchObject({
      why: 'sign_in_lapses',
      operation: 'browser.session_open',
    });
    await set('accounts', account, 'code_source', 'authenticator');
    expect(product(await compute(), products.pad).first_stop?.why).toBe('sign_in_lapses');
    await set('venues', venues.x, 'hosts', ['x.com']);
    await world.insert('vault_entries', { account_id: account, kind: 'totp_seed', origin: 'https://x.com' });
    // totp_seed alone without a matching password entry does not let the account sign in itself.
    expect(product(await compute(), products.pad).first_stop?.why).toBe('sign_in_lapses');
    await world.insert('vault_entries', { account_id: account, kind: 'password', origin: 'https://x.com' });
    expect(product(await compute(), products.pad).first_stop?.why).toBe('standing_approval_ends');
  });

  it('treats Google SSO vault entries as unattended-ready for non-Google venues', async () => {
    const account = idOf('account x');
    await world.query(
      `update standing_approvals set kind = 'browser_post', route = 'browser' where id = $1`,
      [standing.x],
    );
    await world.insert('browser_profiles', {
      account_id: account,
      place: 'cloud',
      runner_id: null,
      state: 'ready',
      signed_in_at: world.at(-day),
      file_key: 'profile',
      wrapped_key: Buffer.alloc(32),
      sign_in_ends_at: world.at(4 * day),
    });
    await world.insert('org_venue_overrides', {
      venue_id: venues.x,
      autopost: JSON.stringify({ [account]: { by: idOf('membership'), at: world.at(0) } }),
      paused_at: null,
      text_tier: null,
    });
    await set('accounts', account, 'code_source', 'authenticator');
    await set('venues', venues.x, 'hosts', ['x.com']);
    await world.insert('vault_entries', {
      account_id: account,
      kind: 'totp_seed',
      origin: 'https://accounts.google.com',
    });
    expect(product(await compute(), products.pad).first_stop?.why).toBe('sign_in_lapses');
    await world.insert('vault_entries', {
      account_id: account,
      kind: 'password',
      origin: 'https://accounts.google.com',
    });
    expect(product(await compute(), products.pad).first_stop?.why).toBe('standing_approval_ends');
  });

  it('counts a decision that keeps waiting, and none that is taken by default', async () => {
    const item = await world.insert('plan_items', {
      product_id: products.hopsesh,
      state: 'proposed',
      answer_by: world.at(day),
      default_action: 'accept',
      defaulted_at: null,
    });
    await set('tasks', idOf('bluesky note'), 'plan_item_id', item);
    expect(product(await compute(), products.hopsesh).first_stop?.why).toBe('standing_approval_ends');
    await set('plan_items', item, 'default_action', 'wait');
    const hopsesh = product(await compute(), products.hopsesh);
    expect(hopsesh.first_stop).toMatchObject({ why: 'decision_waits', operation: 'plan.item_accept' });
    expect(dayOf(hopsesh.runs_alone_until)).toBe('2027-01-12');
  });

  it('reads the text of a draft and the review it answers', async () => {
    const draft_id = await world.insert('drafts', {
      task_id: idOf('bluesky note'),
      venue_id: venues.bluesky,
      account_id: idOf('account bluesky'),
      text_kind: 'reply',
      state: 'ready',
    });
    const why = async (id: string) => product(await compute(), id).first_stop?.why;
    expect(await why(products.hopsesh)).toBe('standing_approval_ends');
    await world.insert('draft_versions', { draft_id, version: 2, author_kind: 'person_agent' });
    expect(await why(products.hopsesh)).toBe('approvals_run_out');

    const review = await world.insert('store_reviews', {
      product_id: products.pad,
      stars: 5,
      kind: 'praise',
      hostile: false,
      sorted_at: world.at(0),
      task_id: null,
    });
    await world.insert('tasks', {
      product_id: products.pad,
      kind: 'stores.review_reply',
      engine: 'stores',
      route: 'api',
      venue_id: venues.play,
      account_id: idOf('account play'),
      campaign_id: null,
      after_task_id: null,
      plan_item_id: null,
      record_kind: 'store_review',
      record_id: review,
      due_date: '2027-01-20',
      state: 'scheduled',
    });
    expect(await why(products.pad)).toBe('standing_approval_ends');
    await set('store_reviews', review, 'stars', 2);
    expect(await why(products.pad)).toBe('approvals_run_out');
  });

  it('stops everything that leaves with the pause of outbound work', async () => {
    await world.query('update org_settings set outbound_paused = true, outbound_paused_at = $1', [
      world.at(0),
    ]);
    const runway = await compute();
    await world.query('update org_settings set outbound_paused = false');
    expect([runway.runs_alone_until, runway.first_stop_at, runway.first_stop]).toEqual([null, null, null]);
    const all = runway.products.flatMap(({ streams }) => streams);
    expect(all.every(({ stopped }) => stopped)).toBe(true);
    expect(stream(runway, products.pad, 'posts and replies on X').move?.operation).toBe(
      'org.outbound_resume',
    );
  });

  it('gives an archived product no streams and no date', async () => {
    await compute();
    await set('products', products.mrfix, 'state', 'archived');
    const runway = await compute();
    await set('products', products.mrfix, 'state', 'planned');
    expect(dayOf(runway.first_stop_at)).toBe('2027-02-01');
    expect(await world.row('products', products.mrfix)).toMatchObject({ streams: [], first_stop: null });
  });
});

describe('runway.low', () => {
  it('is written once for a stream, and again only after its date moved away', async () => {
    const email = `email_outreach:${mailboxId}`;
    await compute();
    // Two days and ten minutes.
    expect(await lows()).toEqual([]);
    world.clock.advance(3_600_000);
    await compute();
    world.clock.advance(3_600_000);
    await compute();
    expect(await lows()).toEqual([email]);

    await world.query(`update sequence_messages set scheduled_at = $1 where scheduled_at = $2`, [
      new Date('2027-01-18T09:00:00Z'),
      new Date('2027-01-14T09:10:00Z'),
    ]);
    await compute();
    expect(await lows()).toEqual([email]);
    world.clock.set(new Date('2027-01-17T09:00:00Z'));
    await compute();
    expect(await lows()).toEqual([email, email]);
  });

  it('is written for a second stream of its own', async () => {
    world.clock.advance(3_600_000);
    await compute();
    await set('standing_approvals', standing.play, 'ends_at', world.at(day));
    await compute();
    await compute();
    expect(await lows()).toEqual([
      `email_outreach:${mailboxId}`,
      `review_replies:${venues.play}:${idOf('account play')}`,
    ]);
  });
});

describe('the edges', () => {
  it('reads and writes one organization alone', async () => {
    const other = randomUUID();
    await world.query(`insert into organizations (id, name) values ($1, 'Tidewater')`, [other]);
    const theirs = await world.insert('products', { org_id: other, key: 'theirs', name: 'Theirs' });
    await world.insert('sequences', {
      org_id: other,
      product_id: products.mrfix,
      campaign_id: campaignId,
      state: 'waiting_for_approval',
    });
    const runway = await compute();
    expect(runway.products.map(({ name }) => name).sort()).toEqual(['MrFix', 'Pad', 'hopsesh']);
    expect(stream(runway, products.mrfix, 'email outreach').held).toHaveLength(1);
    expect(await world.row('products', theirs)).toMatchObject({ runs_alone_until: null, streams: [] });
    await world.query('delete from organizations where id = $1', [other]);
  });

  it('answers one product, beside both dates of the organization', async () => {
    await compute();
    const runway = await world.as(job, 'queue.runway_get', ({ trx }) =>
      readRunway(trx, orgId, { product_id: products.pad }),
    );
    expect(runway.products.map(({ key }) => key)).toEqual(['pad']);
    expect(dayOf(runway.first_stop_at)).toBe('2027-01-14');
  });

  it('is queued once after events that can move a date, and never after its own', async () => {
    const { jobs } = createFakePorts({ clock: world.clock, ids: world.ids });
    const consumer = createRunwayConsumer(jobs.port);
    const take = (...names: string[]) =>
      world.as(job, 'event.dispatch', ({ trx }) =>
        consumer.take(trx, orgId, names.map((name) => ({ name })) as never),
      );
    await take('runway.low', 'notice.sent');
    expect(jobs.added).toEqual([]);
    await take('standing.given', 'approval.used');
    expect(jobs.added).toMatchObject([
      { kind: 'runway.compute', payload: { org_id: orgId }, key: runwayJob(orgId).key },
    ]);
    expect(runwayMovers).not.toContain('runway.low');
    // The streams that a budget holds stop when it is spent, and not at the next midnight.
    await take('budget.spent');
    expect(jobs.added).toHaveLength(2);
  });
});
