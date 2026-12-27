/** The autonomy table, the breakpoints and `confirm`, and the approvals of the platform. Chapter 23 section 15. */

import type { PortCall } from '@superseo/api-contract/ports';
import { json, type Trx } from '@superseo/db';
import { buildBrowserSession } from '@superseo/testing/builders/connections_browser';
import { codonic, staff } from '@superseo/testing/world';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { approvePlatform, rejectPlatform } from '../index.ts';
import { decidePlatform, redeemPlatform } from '../platform.ts';
import { createReleaseWorld, type ReleaseWorld } from './world.ts';

const day = 86_400_000;
const set = { set_by: null, set_at: '2027-01-12T09:00:00.000Z' };
let world: ReleaseWorld;
beforeEach(async () => {
  world = await createReleaseWorld();
});
afterEach(() => world.app.close());

const tighten = (settings: { autonomy?: object; breakpoints?: object }) =>
  world.change('org_settings', {
    ...(settings.autonomy === undefined ? {} : { autonomy: json(settings.autonomy as never) }),
    ...(settings.breakpoints === undefined ? {} : { breakpoints: json(settings.breakpoints as never) }),
  });
type Asked = { status: string; approval?: { id: string; fingerprint: string } };
const call = async (operation: string, input: object, by = world.agent) =>
  (await by.call(operation, input, { confirm: true })) as unknown as Asked;

describe('a line that an agent confirms', () => {
  it('runs with the word of a platform agent, and never without it', async () => {
    const operation = 'source.pull_request_open';
    const input = { product_id: world.product.id };
    const would = (await world.agent.call(operation, input, { confirm: false })) as { status: string };
    expect(would.status).toBe('needs_confirm');
    expect(world.did).toEqual([]);
    expect((await call(operation, input)).status).toBe('ok');
    expect(world.did).toEqual([operation]);
  });
});

describe('a row that an admin tightened', () => {
  it('makes an agent wait, and a person not; the yes runs the call once', async () => {
    await tighten({ autonomy: { research_and_drafts: { value: 'wait', ...set } } });
    const input = { product_id: world.product.id };
    const asked = await call('source.audit_start', input);
    expect(asked.status).toBe('pending_approval');
    const id = asked.approval?.id ?? '';
    expect(await world.row(id)).toMatchObject({
      kind: 'breakpoint',
      breakpoint: 'research_and_drafts',
      operation: 'source.audit_start',
    });
    expect(world.did).toEqual([]);
    expect((await call('source.audit_start', input)).approval?.id).toBe(id);
    expect((await call('source.audit_start', input, world.member)).status).toBe('ok');
    await world.member.ok('approval.give', { approval_id: id, fingerprint: asked.approval?.fingerprint });
    expect(world.did).toEqual(['source.audit_start', 'source.audit_start']);
    expect((await world.row(id)).state).toBe('used');
  });

  it('never lets out what waits for a person anyway', async () => {
    await tighten({
      autonomy: { publish_as_you: { value: 'go', ...set }, contact_new_person: { value: 'go' } },
    });
    const { status } = await call('approval.request', world.post(await world.draft()), world.supervisor);
    expect(status).toBe('pending_approval');
    expect(world.did).toEqual([]);
  });
});

describe('each breakpoint', () => {
  it('waits only for the calls that match it', async () => {
    const cases: [string, string, object, 'ok' | 'pending_approval'][] = [
      ['pull_request', 'source.pull_request_open', {}, 'pending_approval'],
      ['pull_request', 'source.audit_start', {}, 'ok'],
      ['browser_write', 'browser.act', {}, 'pending_approval'],
      ['paid_collection', 'metric.collect_paid', {}, 'pending_approval'],
      ['new_venue', 'task.create', { venue_id: world.place.id }, 'pending_approval'],
      ['new_venue', 'task.create', {}, 'ok'],
      ['new_account', 'task.create', { account_id: world.account.id }, 'ok'],
    ];
    for (const [key, operation, input, expected] of cases) {
      await tighten({ breakpoints: { [key]: set } });
      const { status, approval } = await call(operation, { ...input, product_id: world.product.id, n: key });
      expect(status, `${key} ${operation}`).toBe(expected);
      if (approval !== undefined) expect((await world.row(approval.id)).breakpoint).toBe(key);
    }
    const fresh = await world.accountWith({ first_used_at: null });
    await tighten({ breakpoints: { new_account: set } });
    const item = world.post(await world.draft(), { account_id: fresh.id });
    const { approval } = await call('approval.request', item);
    expect(await world.row(approval?.id ?? '')).toMatchObject({
      kind: 'breakpoint',
      breakpoint: 'new_account',
    });
  });

  it('does not ask again for what a session carries out after its yes', async () => {
    await tighten({ breakpoints: { browser_write: set, new_account: set } });
    const fresh = await world.accountWith({ first_used_at: null });
    const item = { ...world.post(await world.draft(), { account_id: fresh.id }), route: 'browser' };
    const { approval } = await call('approval.request', item);
    const approval_id = approval?.id ?? '';
    expect(await world.row(approval_id)).toMatchObject({ kind: 'breakpoint' });
    const session = (values: object) =>
      buildBrowserSession(world.build, {
        org_id: world.org_id,
        account_id: fresh.id,
        state: 'running',
        ...values,
      });
    const act = async (session_id: string) =>
      (await call('browser.act', { product_id: world.product.id, account_id: fresh.id, session_id })).status;
    const carrying = await session({ approval_id });
    expect(await act(carrying.id)).toBe('pending_approval');
    await world.member.ok('approval.give', { approval_id, fingerprint: approval?.fingerprint });
    expect((await world.row(approval_id)).state).toBe('approved');
    expect(await act(carrying.id)).toBe('ok');
    // Another session of the account has no yes behind it.
    expect(await act((await session({ account_id: null })).id)).toBe('pending_approval');
  });

  it('holds the first use of an account, and no other call that names it', async () => {
    const fresh = await world.accountWith({ first_used_at: null });
    await tighten({ breakpoints: { new_account: set } });
    const about = { account_id: fresh.id, product_id: world.product.id };
    expect((await call('source.audit_start', { ...about, n: 'names it' })).status).toBe('ok');
    // A post that is queued for it plans that first use.
    expect((await call('task.create', { ...about, n: 'plans it' })).status).toBe('pending_approval');
    const { approval } = await call('browser.act', { ...about, n: 'uses it' });
    expect((await world.row(approval?.id ?? '')).breakpoint).toBe('new_account');
  });
});

describe('the approvals of the platform', () => {
  const run = <Result>(who: 'owner' | 'admin' | 'agent', work: (call: PortCall<Trx>) => Promise<Result>) => {
    const { api } = world.app.admin;
    const { identityId } = who === 'admin' ? staff.admin : staff.owner;
    const caller = {
      kind: who === 'agent' ? 'person_agent' : 'person',
      server: 'admin',
      channel: null,
      identityId,
      role: who === 'admin' ? 'admin' : 'owner',
      sessionId: who === 'agent' ? null : world.account.id,
      loginId: who === 'agent' ? world.account.id : null,
    };
    return api.database.transaction({ kind: 'person', app: 'admin', identityId } as never, (trx) =>
      work({
        trx,
        caller,
        operation: 'customer.delete',
        orgId: codonic.id,
        clock: world.clock,
        ids: api.ids,
        emit: () => Promise.reject(new Error('It has no event')),
        enqueue: () => Promise.reject(new Error('It has no job')),
      } as unknown as PortCall<Trx>),
    );
  };
  const item = { payload: { org_id: codonic.id }, product_id: null, standing_kind: null, note: 'They asked' };
  const ask = async () => {
    const answer = await run('agent', (call) => decidePlatform(call, item, 'https://admin.example'));
    if (answer.outcome !== 'pending_approval') throw new Error('It was released');
    return answer.approval;
  };

  it('waits for the owner, runs once, and is asked for once', async () => {
    const asked = await ask();
    expect(asked.link).toBe(`https://admin.example/customers/${codonic.id}#request-${asked.id}`);
    expect((await ask()).id).toBe(asked.id);
    expect(await world.app.find('platform_approvals', asked.id)).toMatchObject({
      state: 'pending',
      org_name: 'Codonic',
      reason: 'They asked',
    });
    const yes = { approval_id: asked.id, fingerprint: asked.fingerprint };
    await expect(run('agent', (call) => redeemPlatform(call, asked.id))).rejects.toMatchObject({
      refusal: { reason: 'state' },
    });
    await expect(run('agent', (call) => approvePlatform(call, yes))).rejects.toMatchObject({
      refusal: { reason: 'never' },
    });
    await expect(run('admin', (call) => approvePlatform(call, yes))).rejects.toMatchObject({
      refusal: { reason: 'role' },
    });
    await expect(
      run('owner', (call) => approvePlatform(call, { ...yes, fingerprint: '0000 0000 0000' })),
    ).rejects.toMatchObject({ refusal: { reason: 'state' } });
    await run('owner', (call) => approvePlatform(call, yes));
    const redeemed = await run('owner', (call) => redeemPlatform(call, asked.id));
    expect(redeemed).toMatchObject({
      operation: 'customer.delete',
      payload_is: 'item',
      item: { payload: item.payload, kind: 'item' },
    });
    await expect(run('owner', (call) => redeemPlatform(call, asked.id))).rejects.toMatchObject({
      refusal: { reason: 'state' },
    });
  });

  it('is rejected with a reason, and expires after 7 days', async () => {
    const first = await ask();
    const no = (reason: string) =>
      run('owner', (call) => rejectPlatform(call, { approval_id: first.id, reason }));
    await expect(no(' ')).rejects.toMatchObject({ refusal: { reason: 'invalid' } });
    expect((await no('Not yet')).state).toBe('rejected');
    const second = await ask();
    expect(second.id).not.toBe(first.id);
    world.clock.advance(7 * day);
    await expect(
      run('owner', (call) => approvePlatform(call, { approval_id: second.id })),
    ).rejects.toMatchObject({
      refusal: { reason: 'expired' },
    });
    // Asked for again before the sweep saw it, the old one makes room.
    expect((await ask()).id).not.toBe(second.id);
    const { state } = await run('owner', ({ trx }) =>
      trx
        .selectFrom('platform_approvals')
        .select('state')
        .where('id', '=', second.id)
        .executeTakeFirstOrThrow(),
    );
    expect(state).toBe('expired');
  });
});
