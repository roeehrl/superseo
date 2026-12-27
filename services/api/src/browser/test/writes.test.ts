/**
 * What becomes of a write and of a sign-in after a person had the keyboard: a press whose end nobody knew, the files
 * of a form, the text in the recording, and a sign-in that was handed back too early. Chapter 24 section 10.
 */
import { createHash } from 'node:crypto';
import { buildFile } from '@superseo/testing/builders/mcp_events_platform';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildAsset } from '@superseo/testing/builders/stores_oss';
import type { FakeBroker } from '@superseo/testing/fakes/browser-broker';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  buildApprovedText,
  buildApprovedWrite,
  buildOpenWeb,
  buildSignedIn,
  change,
  page,
  site,
  switchOff,
  switchOn,
  thePost,
} from '../../../test/routes/main/browser/world.ts';
import { asksWhetherSent } from '../../domain/browser/settling.ts';
import { itemOf, onceOf, prepareWrite, textWasApproved, writeOnPage } from '../../domain/browser/writing.ts';
import { codonic } from '../../testing.ts';
import { asHandler, cloudOf, createLiveApp, endAll, type LiveApp, signedInAt } from './world.ts';

const org_id = codonic.id;
const minute = 60_000;
const origin = `https://${site}`;
const unclear = 'The page did not say whether it was sent';
let live: LiveApp;
beforeAll(async () => {
  live = await createLiveApp();
});
afterAll(() => live.close());
afterEach(async () => {
  await switchOff(live.app, 'cloud_signed_in');
  await endAll(live);
  await live.stopBrokers();
});

const session = (id: string) => live.app.find('browser_sessions', id);
const inState = (id: string, state: string) =>
  live.until(async () => (await session(id))?.state === state, `The session is not ${state}`);
const lookUp = <Row>(table: 'handoffs' | 'placements', column: string, value: string) =>
  live.app.owner.transaction(
    { kind: 'job', app: 'app' },
    (trx) =>
      trx
        .selectFrom(table as 'handoffs')
        .selectAll()
        .where(column as 'session_id', '=', value)
        .execute() as unknown as Promise<Row[]>,
  );

/** An approved post of an account, in a session that runs, and the press of it on a page that says nothing. */
async function pressed() {
  await switchOn(live.app, 'cloud_signed_in');
  const cloud = await cloudOf(live);
  const signedIn = await buildSignedIn(live.app, { state: 'sending' });
  await signedInAt(live, signedIn.account.id, null);
  const { approval, version, body } = await buildApprovedText(live.app, signedIn);
  const { id } = await live.app.as.member.ok('browser.session_open', {
    task_id: signedIn.task.id,
    account_id: signedIn.account.id,
  });
  await change(live.app, 'browser_sessions', id, { approval_id: approval.id });
  await live.port.wake(org_id);
  await inState(id, 'running');
  saysNothing(cloud);
  const input = {
    ...thePost(id),
    fields: [{ name: 'Text', value: body }],
    draft_version_id: version.id,
  };
  const answer = await live.app.as.member.ok('browser.act', input);
  expect(answer).toMatchObject({ state: 'handoff', placement_id: null });
  return { cloud, id, signedIn, approval, input, handoff_id: answer.handoff_id ?? '' };
}
const saysNothing = (cloud: FakeBroker) =>
  cloud.on('act', async ({ session_id, once, address }) => {
    const line = { n: 1, what: 'press', address, once, outcome: 'failed', reason: unclear } as const;
    await cloud.step(session_id, line);
    return { outcome: 'hand_off', reason: 'outside_payload', detail: unclear, origin, was_pressed: true };
  });
/** The person takes the keyboard, looks on the site and hands the session back with their word. */
const take = (handoff_id: string) => live.app.as.member.ok('browser.handoff_take', { handoff_id });
const giveBack = (handoff_id: string, said: { was_sent?: boolean; url?: string } = {}) =>
  live.app.as.member.ok('browser.handoff_return', { handoff_id, ...said });
const notGivenBack = (handoff_id: string, said: { was_sent?: boolean; url?: string } = {}) =>
  live.app.as.member.refused('browser.handoff_return', { handoff_id, ...said });
const asks = (id: string) => asHandler(live, (ctx) => asksWhetherSent(ctx, id));

describe('a press whose end nobody knows', () => {
  it('is asked of the person, and what was sent gets its post, its used approval and the end of its task', async () => {
    const { cloud, id, signedIn, approval, input, handoff_id } = await pressed();
    expect(await live.app.find('approvals', approval.id)).toMatchObject({
      state: 'approved',
      sending_since: null,
    });
    expect(await asks(id)).toBe(true);
    await take(handoff_id);
    expect(await notGivenBack(handoff_id)).toMatchObject({ reason: 'invalid', field: 'was_sent' });
    // An address of another site is none of this post.
    const elsewhere = { was_sent: true, url: 'https://elsewhere.example/1' };
    expect(await notGivenBack(handoff_id, elsewhere)).toMatchObject({ reason: 'invalid', field: 'url' });
    expect(await live.app.find('approvals', approval.id)).toMatchObject({ state: 'approved' });

    const url = `${origin}/posts/found`;
    await giveBack(handoff_id, { was_sent: true, url });
    const [placed, ...more] = await lookUp<{ id: string }>('placements', 'approval_id', approval.id);
    expect(more).toEqual([]);
    expect(placed).toMatchObject({
      state: 'recorded',
      url,
      is_shared_url: false,
      approval_id: approval.id,
      task_id: signedIn.task.id,
      account_id: signedIn.account.id,
    });
    expect(await live.app.find('approvals', approval.id)).toMatchObject({ state: 'used' });
    expect(await live.app.find('tasks', signedIn.task.id)).toMatchObject({ state: 'done' });
    // Once is enough, and nothing presses it again.
    expect(await asks(id)).toBe(false);
    expect(await live.app.as.member.ok('browser.act', input)).toMatchObject({
      state: 'done',
      placement_id: placed?.id,
    });
    expect(cloud.askedFor('act')).toHaveLength(1);
  });

  it('is done once more when the person says that it was not sent', async () => {
    const { cloud, id, approval, input, handoff_id } = await pressed();
    await take(handoff_id);
    await giveBack(handoff_id, { was_sent: false });
    expect(await asks(id)).toBe(false);
    expect(await lookUp('placements', 'approval_id', approval.id)).toEqual([]);
    cloud.on('act', async ({ session_id, once, address, again }) => {
      expect(again).toBe(true);
      const url = `${address}/posted`;
      await cloud.step(session_id, { n: 2, what: 'press', address: url, once });
      return { outcome: 'done', url, step: 2 };
    });
    const done = await live.app.as.member.ok('browser.act', input);
    expect(done).toMatchObject({ state: 'done', approval_id: approval.id });
    expect(await lookUp('placements', 'approval_id', approval.id)).toHaveLength(1);
    expect(cloud.askedFor('act')).toHaveLength(2);
  });

  it('is asked again of the next session of the item, and never pressed there', async () => {
    const { cloud, approval, input } = await pressed();
    // Nobody took the hand-off, and its session is over.
    await endAll(live);
    const { id } = await live.app.as.member.ok('browser.session_open', { approval_id: approval.id });
    await live.port.wake(org_id);
    await inState(id, 'running');
    const again = await live.app.as.member.ok('browser.act', { ...input, session_id: id });
    expect(again).toMatchObject({ state: 'handoff', session_id: id });
    expect(cloud.askedFor('act')).toHaveLength(1);
    expect(await asks(id)).toBe(true);
  });

  it('says nothing of what is only a page of a form', async () => {
    const cloud = await cloudOf(live);
    const { task } = await buildOpenWeb(live.app, { state: 'finished' });
    const { id } = await live.app.as.member.ok('browser.session_open', { task_id: task.id });
    await live.port.wake(org_id);
    await inState(id, 'running');
    saysNothing(cloud);
    const press = { session_id: id, address: page, fields: [], control: 'Next' };
    const { handoff_id, state } = await live.app.as.member.ok('browser.act', press);
    expect(state).toBe('handoff');
    await take(handoff_id ?? '');
    await giveBack(handoff_id ?? '', { was_sent: true });
    expect(await asks(id)).toBe(false);
    expect(await lookUp('placements', 'task_id', task.id)).toEqual([]);
  });
});

it('keeps the text of an approved write in the recording, and of nothing else', async () => {
  const cloud = await cloudOf(live);
  const { task } = await buildOpenWeb(live.app, { state: 'finished' });
  const { id } = await live.app.as.member.ok('browser.session_open', { task_id: task.id });
  await live.port.wake(org_id);
  await inState(id, 'running');
  const once = 'the key of a write';
  await cloud.step(id, { n: 1, what: 'type', address: page, once, element: 'Title', text: 'Pad 2 is out' });
  await cloud.step(id, {
    n: 2,
    what: 'type',
    address: page,
    element: 'Search',
    text: 'what nobody approved',
  });
  const { recording } = await live.app.as.member.ok('browser.session_get', { session_id: id });
  const film = await live.app.as.member.ok('browser.recording_get', { recording_id: recording?.id ?? '' });
  expect(film.actions).toMatchObject([
    { n: 1, what: 'type', text: 'Pad 2 is out' },
    { n: 2, what: 'type', text: null },
  ]);
  expect(JSON.stringify(film)).not.toContain('what nobody approved');
});

describe('the files of a form', () => {
  const picture = Buffer.from('the bytes of a picture');
  const sha256 = createHash('sha256').update(picture).digest('hex');
  async function asset(product_id: string, values: Record<string, unknown> = {}) {
    const { files } = live.app.main.api.ports;
    const r2_key = `org/${org_id}/assets/${product_id}/${values.name ?? 'front.png'}`;
    await files.put({ key: r2_key, body: picture, content_type: 'image/png' });
    const file = await buildFile(live.app.build, {
      org_id,
      kind: 'upload',
      state: 'ready',
      name: 'front.png',
      content_type: 'image/png',
      size_bytes: picture.length,
      ready_at: live.app.clock.now(),
      r2_key,
    });
    return buildAsset(live.app.build, {
      org_id,
      product_id,
      file_id: file.id,
      state: 'current',
      demo_check_result: 'pass',
      ...(values.asset as object),
    });
  }
  async function opened() {
    const cloud = await cloudOf(live);
    const { task, product, venue, account } = {
      ...(await buildOpenWeb(live.app, { state: 'finished' })),
      account: null,
    };
    const { version, approval, body } = await buildApprovedText(live.app, { task, product, venue, account });
    await change(live.app, 'approvals', approval.id, { state: 'used', used_at: live.app.clock.now() });
    const { id } = await live.app.as.member.ok('browser.session_open', { task_id: task.id });
    await live.port.wake(org_id);
    await inState(id, 'running');
    const input = {
      session_id: id,
      address: page,
      fields: [{ name: 'Description', value: body }],
      control: 'Submit',
      draft_version_id: version.id,
    };
    const nameThem = (ids: string[]) =>
      live.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.updateTable('draft_versions').set({ asset_ids: ids }).where('id', '=', version.id).execute(),
      );
    return { cloud, id, product, input, nameThem };
  }

  it('go out as they were approved: named by their hash, from an address that lasts minutes', async () => {
    const { cloud, product, input, nameThem } = await opened();
    const front = await asset(product.id);
    await nameThem([front.id]);
    const files = [{ field: 'Screenshot', asset_id: front.id }];
    const { payload, done } = await asHandler(live, async (ctx) => {
      const prepared = await prepareWrite(ctx, { ...input, files });
      await textWasApproved(ctx, prepared);
      const { session, payload } = prepared;
      return { payload, done: await writeOnPage(ctx, { session, payload, once: onceOf(prepared) }) };
    });
    // What a person says yes to, and what the hash of the item covers.
    expect(payload.files).toEqual([
      {
        field: 'Screenshot',
        asset_id: front.id,
        name: 'front.png',
        content_type: 'image/png',
        size_bytes: picture.length,
        sha256,
      },
    ]);
    expect(done).toMatchObject({ state: 'done' });
    const [sent] = cloud.askedFor('act');
    expect(sent?.files).toMatchObject([{ field: 'Screenshot', name: 'front.png', sha256 }]);
    const fetched = await live.app.fakes.files.fetch(sent?.files[0]?.link ?? '');
    expect(Buffer.from(await fetched.arrayBuffer())).toEqual(picture);
    // The address is in no row: it works for whoever has it.
    expect(JSON.stringify(payload)).not.toContain('X-Amz');
    await live.app.clock.advance(6 * minute);
    expect((await live.app.fakes.files.fetch(sent?.files[0]?.link ?? '')).ok).toBe(false);
  });

  it('are those of the approved version, of the product, checked, and there', async () => {
    const { cloud, product, input, nameThem } = await opened();
    const prepare = (asset_id: string) =>
      asHandler(live, async (ctx) => {
        const prepared = await prepareWrite(ctx, { ...input, files: [{ field: 'Screenshot', asset_id }] });
        await textWasApproved(ctx, prepared);
      });
    const other = await asset(product.id, { name: 'other.png' });
    await nameThem([]);
    await expect(prepare(other.id)).rejects.toMatchObject({ refusal: { reason: 'guardrail' } });
    const unchecked = await asset(product.id, { name: 'new.png', asset: { demo_check_result: 'pending' } });
    await nameThem([other.id, unchecked.id]);
    await expect(prepare(other.id)).resolves.toBeUndefined();
    await expect(prepare(unchecked.id)).rejects.toMatchObject({ refusal: { reason: 'guardrail' } });
    const foreign = await asset((await buildProduct(live.app.build, { org_id })).id, { name: 'foreign.png' });
    await expect(prepare(foreign.id)).rejects.toMatchObject({
      refusal: { reason: 'invalid', field: 'files' },
    });
    await expect(prepare(org_id)).rejects.toMatchObject({ refusal: { reason: 'not_found' } });
    const link = await buildAsset(live.app.build, {
      org_id,
      product_id: product.id,
      demo_check_result: 'pass',
    });
    await expect(prepare(link.id)).rejects.toMatchObject({ refusal: { reason: 'state' } });
    expect(cloud.askedFor('act')).toEqual([]);
  });

  it('change the hash of the item, and an item without files keeps the hash it had', async () => {
    await switchOn(live.app, 'cloud_signed_in');
    await cloudOf(live);
    const signedIn = await buildSignedIn(live.app);
    await signedInAt(live, signedIn.account.id, null);
    const { id } = await live.app.as.member.ok('browser.session_open', {
      task_id: signedIn.task.id,
      account_id: signedIn.account.id,
    });
    const approval = await buildApprovedWrite(live.app, signedIn);
    await change(live.app, 'browser_sessions', id, { approval_id: approval.id });
    const front = await asset(signedIn.product.id);
    const isSame = (files?: { field: string; asset_id: string }[]) =>
      asHandler(live, async (ctx) => (await prepareWrite(ctx, { ...thePost(id), files })).carries?.is_same);
    expect(await isSame()).toBe(true);
    expect(await isSame([{ field: 'Picture', asset_id: front.id }])).toBe(false);
    const item = await asHandler(live, async (ctx) =>
      itemOf(
        ctx,
        await prepareWrite(ctx, { ...thePost(id), files: [{ field: 'Picture', asset_id: front.id }] }),
        null,
      ),
    );
    expect(JSON.stringify(item)).toContain(sha256);
  });
});

describe('a sign-in by a person', () => {
  async function signingIn() {
    await switchOn(live.app, 'cloud_signed_in');
    const cloud = await cloudOf(live);
    const { account } = await buildSignedIn(live.app);
    const { id } = await live.app.as.member.ok('browser.session_open', {
      account_id: account.id,
      sign_in_at: { place: 'cloud' },
    });
    await live.port.wake(org_id);
    await inState(id, 'running');
    const { handoff_id } = await cloud.report('hand_off', {
      session_id: id,
      reason: 'sign_in',
      detail: 'Sign in, then hand it back',
      origin,
    });
    await live.app.as.member.ok('browser.handoff_take', { handoff_id });
    const profile = async () => live.app.find('browser_profiles', (await session(id))?.profile_id ?? '');
    return { cloud, id, handoff_id, profile, account };
  }
  const giveBack = (handoff_id: string) =>
    live.app.as.member.refused('browser.handoff_return', { handoff_id });

  it('is not ready while the page still asks, and the person keeps the keyboard', async () => {
    const { cloud, id, handoff_id, profile } = await signingIn();
    let shows: 'asks' | 'signed_in' = 'asks';
    cloud.on('sign_in_look', () => ({
      shows,
      wall: shows === 'asks' ? 'code' : null,
      is_same_page: true,
    }));
    for (const _ of [1, 2]) {
      const refused = await giveBack(handoff_id);
      expect(refused).toMatchObject({ reason: 'state' });
      expect(JSON.stringify(refused)).toContain('The page still asks for a code.');
    }
    expect(await session(id)).toMatchObject({ state: 'handoff' });
    expect(await profile()).toMatchObject({ state: 'signing_in', signed_in_at: null });
    shows = 'signed_in';
    await live.app.as.member.ok('browser.handoff_return', { handoff_id });
    expect(await profile()).toMatchObject({ state: 'ready' });
  });

  it('ends the tasks that asked for it, also one that names the account and no profile', async () => {
    const { handoff_id, account } = await signingIn();
    const { id: product_id } = await buildProduct(live.app.build, { org_id });
    const asked = (record_id: string) =>
      buildTask(live.app.build, {
        org_id,
        product_id,
        kind: 'communities.account_setup',
        state: 'needs_person',
        queue_group: 'unblock',
        record_kind: 'account',
        record_id,
      });
    const [mine, other] = [await asked(account.id), await asked((await buildSignedIn(live.app)).account.id)];
    await live.app.as.member.ok('browser.handoff_return', { handoff_id });
    expect(await live.app.find('tasks', mine.id)).toMatchObject({ state: 'done' });
    expect(await live.app.find('tasks', other.id)).toMatchObject({ state: 'needs_person' });
  });

  it('counts by the word of the person where the page tells nothing, once they said it twice', async () => {
    const { cloud, handoff_id, profile } = await signingIn();
    let looks = 0;
    cloud.on('sign_in_look', () => {
      looks += 1;
      return { shows: 'unsure', wall: null, is_same_page: looks > 1 };
    });
    expect(await giveBack(handoff_id)).toMatchObject({ reason: 'state' });
    expect(await profile()).toMatchObject({ state: 'signing_in' });
    await live.app.as.member.ok('browser.handoff_return', { handoff_id });
    expect(await profile()).toMatchObject({ state: 'ready' });
  });
});

it('is not visited again within a day, however soon a cookie of the sign-in ends', async () => {
  await switchOn(live.app, 'cloud_signed_in');
  const cloud = await cloudOf(live);
  const { task, account } = await buildSignedIn(live.app);
  const profile = await signedInAt(live, account.id, null);
  const { id } = await live.app.as.member.ok('browser.session_open', {
    task_id: task.id,
    account_id: account.id,
  });
  await live.port.wake(org_id);
  await inState(id, 'running');
  const now = live.app.clock.now().getTime();
  const sign_in_ends_at = new Date(now + 30 * minute);
  await cloud.report('signed_in', {
    session_id: id,
    origins: [origin],
    sign_in_ends_at: sign_in_ends_at.toISOString(),
  });
  expect(await live.app.find('browser_profiles', profile.id)).toMatchObject({
    sign_in_ends_at,
    keep_alive_due_at: new Date(now + 24 * 60 * minute),
  });
});
