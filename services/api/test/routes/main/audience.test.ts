import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildLead } from '@superseo/testing/builders/outreach';
import { buildCampaign, buildPlan, buildPlanItem } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
let pad: string;
let other: string;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
});
afterAll(() => app.close());

const audience = (values: Record<string, unknown> = {}) =>
  buildAudience(app.build, { org_id, product_id: pad, ...values });

conforms('main', 'audience', () => app, {
  'audience.list': async () => ({ product_id: (await audience()).product_id }),
  'audience.get': async () => ({ audience_id: (await audience()).id }),
  'audience.save': async () => ({
    product_id: (await buildProduct(app.build, { org_id })).id,
    name: `Studios ${app.build.next()}`,
  }),
  'audience.confirm': async () => ({ audience_id: (await audience()).id }),
  'audience.remove': async () => ({ audience_id: (await audience()).id }),
});

describe('audience.list and audience.get', () => {
  test('filter by product and state, in pages', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const first = await audience({ product_id, state: 'confirmed', confirmed_by: people.lin.membershipId });
    await app.clock.advance(1000);
    const second = await audience({ product_id });
    const page = await app.as.viewer.ok('audience.list', { product_id, limit: 1 });
    expect(page.items.map(({ id }) => id)).toEqual([second.id]);
    const next = await app.as.viewer.ok('audience.list', { product_id, cursor: page.next_cursor ?? '' });
    expect(next).toMatchObject({
      items: [{ id: first.id, state: 'confirmed', confirmed: { by: { name: 'Lin Wei' } } }],
      next_cursor: null,
    });
    const confirmed = await app.as.viewer.ok('audience.list', { product_id, states: ['confirmed'] });
    expect(confirmed.items.map(({ id }) => id)).toEqual([first.id]);
    const all = await app.as.viewer.ok('audience.list', { limit: 100 });
    expect(all.items.map(({ id }) => id)).toEqual(expect.arrayContaining([first.id, second.id]));
  });

  test('name the campaigns that use it and how many leads match it', async () => {
    const { id } = await audience({ traits: ['3 to 20 people'], roles: ['QA lead'] });
    const campaign = await buildCampaign(app.build, {
      org_id,
      product_id: pad,
      audience_id: id,
      name: 'Studios',
      state: 'discarded',
    });
    await app.clock.advance(1000);
    const active = await buildCampaign(app.build, {
      org_id,
      product_id: pad,
      audience_id: id,
      name: 'Studios again',
      state: 'active',
    });
    await buildLead(app.build, { org_id, product_id: pad, audience_id: id });
    const answer = await app.as.viewer.call('audience.get', { audience_id: id });
    expect(answer).toMatchObject({
      status: 'ok',
      data: {
        traits: ['3 to 20 people'],
        roles: ['QA lead'],
        campaigns: [
          { id: campaign.id, state: 'discarded' },
          { id: active.id, name: 'Studios again', state: 'active' },
        ],
        leads: 1,
      },
      show: { result: { screen: 'Campaign', params: { product: 'pad', campaign: active.id } } },
    });
  });

  test('hold an agent to its product', async () => {
    const theirs = await audience({ product_id: other });
    const agent = app.platformAgent('supervisor', { productId: pad });
    expect(await agent.refused('audience.get', { audience_id: theirs.id })).toMatchObject({
      reason: 'scope',
    });
    const { items } = await agent.ok('audience.list', { limit: 100 });
    expect(new Set(items.map(({ product_id }) => product_id))).toEqual(new Set([pad]));
  });
});

describe('audience.save', () => {
  test('saves a new one as proposed, with when it is decided', async () => {
    const saved = await app.as.member.ok('audience.save', {
      product_id: pad,
      name: 'Small studios',
      description: '3 to 20 people',
      traits: ['Has a site with its work'],
      roles: ['Owner'],
      disqualifiers: ['An agency of more than 50'],
      signals: ['It is hiring'],
    });
    expect(saved).toMatchObject({
      product_id: pad,
      state: 'proposed',
      default_action: expect.stringMatching(/^(accept|wait)$/),
      defaulted_at: null,
      proposed: { by: { name: 'Lin Wei' } },
      confirmed: null,
      signals: ['It is hiring'],
      campaigns: [],
      leads: 0,
    });
    expect(Date.parse(saved.answer_by ?? '')).toBeGreaterThan(app.clock.now().getTime());
    expect((await app.events()).at(-1)).toMatchObject({
      name: 'audience.save',
      record_kind: 'audience',
      record_id: saved.id,
      product_id: pad,
    });
  });

  test('changes what is given, and a confirmed one is proposed again', async () => {
    const held = await audience({
      name: 'Leads of QA',
      traits: ['Uses drawings'],
      state: 'confirmed',
      confirmed_by: people.lin.membershipId,
    });
    const same = await app.as.member.ok('audience.save', { audience_id: held.id, name: 'Leads of QA' });
    expect(same.state).toBe('confirmed');
    const changed = await app.as.member.ok('audience.save', { audience_id: held.id, roles: ['QA lead'] });
    expect(changed).toMatchObject({
      id: held.id,
      name: 'Leads of QA',
      traits: ['Uses drawings'],
      roles: ['QA lead'],
      state: 'proposed',
      confirmed: null,
    });
    expect(changed.answer_by).not.toBeNull();
    expect((await app.audit('audience.save')).at(-1)?.details).toMatchObject({
      changed: ['roles'],
      was: 'confirmed',
    });
  });

  test('says when it was proposed as it stands, and has the runway counted again', async () => {
    const { id, created_at } = await audience({
      answer_by: app.build.at(3_600_000),
      default_action: 'accept',
    });
    await app.clock.advance(3 * 86_400_000);
    const queued = app.fakes.jobs.of('runway.compute').length;
    const saved = await app.as.member.ok('audience.save', { audience_id: id, roles: ['Owner'] });
    expect(saved.proposed.at).toBe(app.clock.now().toISOString());
    expect(created_at.getTime()).toBeLessThan(app.clock.now().getTime());
    expect(app.fakes.jobs.of('runway.compute')).toHaveLength(queued + 1);
    await app.as.member.ok('audience.save', { audience_id: id, roles: ['Owner'] });
    expect(app.fakes.jobs.of('runway.compute')).toHaveLength(queued + 1);
  });

  test('keeps waiting for a person what waits for one', async () => {
    const answer_by = app.build.at(3_600_000);
    const undone = await audience({ answer_by, default_action: 'wait' });
    const agent = app.platformAgent('supervisor', { productId: pad });
    for (const calls of [agent, app.as.member]) {
      const roles = [`Role ${app.build.next()}`];
      expect(await calls.ok('audience.save', { audience_id: undone.id, roles })).toMatchObject({
        default_action: 'wait',
      });
    }
    // The same change to one that a time would decide goes on as before.
    const plain = await audience({ answer_by, default_action: 'accept' });
    expect(await agent.ok('audience.save', { audience_id: plain.id, roles: ['Owner'] })).toMatchObject({
      default_action: 'accept',
    });
  });

  test('gives no time to an agent that changes what a person confirmed', async () => {
    const agent = app.platformAgent('supervisor', { productId: pad });
    const theirs = await audience({ state: 'confirmed', confirmed_by: people.lin.membershipId });
    expect(await agent.ok('audience.save', { audience_id: theirs.id, roles: ['Owner'] })).toMatchObject({
      state: 'proposed',
      default_action: 'wait',
    });
    const byDefault = await audience({ state: 'confirmed', defaulted_at: app.build.at() });
    expect(await agent.ok('audience.save', { audience_id: byDefault.id, roles: ['Owner'] })).toMatchObject({
      state: 'proposed',
      default_action: 'accept',
    });
  });

  test('ends the standing approvals that name another rule of it', async () => {
    const rule = { traits: ['3 to 20 people'], roles: ['Owner'], disqualifiers: ['An agency'] };
    const held = await audience({ ...rule, state: 'confirmed', confirmed_by: people.lin.membershipId });
    const other_one = await audience(rule);
    const campaign = await buildCampaign(app.build, { org_id, product_id: pad, audience_id: held.id });
    const venue_id = (await buildVenue(app.build)).id;
    const examples = [1, 2, 3].map((n) => ({ text: `Example ${n}` }));
    const standingFor = (audience_id: string, state: string, lead_kind: string) =>
      buildStandingApproval(app.build, {
        org_id,
        product_id: pad,
        venue_id,
        kind: 'email_first',
        state,
        ...(state === 'proposed'
          ? {}
          : {
              given_at: app.build.at(),
              starts_at: app.build.at(),
              given_by: people.dana.membershipId,
              examples: json(examples as never),
            }),
        ...(state === 'paused' ? { paused_at: app.build.at() } : {}),
        scope: { campaign: campaign.id, lead_kind, audience_rule: { audience_id, ...rule } },
      } as never);
    const mine = [
      await standingFor(held.id, 'active', 'buyer'),
      await standingFor(held.id, 'proposed', 'partner'),
    ];
    const elsewhere = await standingFor(other_one.id, 'active', 'buyer');
    const states = () =>
      Promise.all(mine.map(async ({ id }) => (await app.find('standing_approvals', id))?.state));
    // Other words about the same people change nothing that was agreed.
    await app.as.member.ok('audience.save', { audience_id: held.id, description: 'Said in another way' });
    expect(await states()).toEqual(['active', 'proposed']);
    await app.as.member.ok('audience.save', { audience_id: held.id, roles: ['Owner', 'QA lead'] });
    expect(await states()).toEqual(['ended', 'ended']);
    expect((await app.audit('audience.save')).at(-1)?.details).toMatchObject({ standing_approvals_ended: 2 });
    for (const { id } of mine) {
      const events = (await app.events()).filter(({ record_id }) => record_id === id);
      expect(events.map(({ name }) => name)).toEqual(['standing.ended']);
    }
    expect((await app.find('standing_approvals', elsewhere.id))?.state).toBe('active');
    await app.as.member.ok('audience.remove', { audience_id: other_one.id });
    expect((await app.find('standing_approvals', elsewhere.id))?.state).toBe('ended');
  });

  test('takes where it was read without asking again', async () => {
    const source = await buildProductSource(app.build, { org_id, product_id: pad });
    const { id } = await audience({ state: 'confirmed', confirmed_by: people.lin.membershipId });
    const written_from = [{ source_id: source.id, place: '/about' }];
    expect(await app.as.member.ok('audience.save', { audience_id: id, written_from })).toMatchObject({
      state: 'confirmed',
      written_from,
    });
    expect(await app.as.member.ok('audience.save', { audience_id: id, roles: ['Owner'] })).toMatchObject({
      state: 'proposed',
      written_from,
    });
    // The person's own words rest on no source.
    expect(await app.as.member.ok('audience.save', { audience_id: id, name: 'Mine' })).toMatchObject({
      written_from: [],
    });
  });

  test('names the run of the supervisor that proposed it', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const agent = app.platformAgent('supervisor', { productId: product_id });
    const saved = await agent.ok('audience.save', { product_id, name: 'By an agent' });
    expect(saved.proposed.by).not.toBeNull();
    expect((await app.find('audiences', saved.id))?.proposed_run_id).not.toBeNull();
    const theirs = await audience({ product_id: other });
    expect(await agent.refused('audience.save', { audience_id: theirs.id, name: 'X' })).toMatchObject({
      reason: 'scope',
    });
  });

  test('refuses no name, no product, another product, a name that is there, and an archived product', async () => {
    const save = (input: Parameters<typeof app.as.member.refused<'audience.save'>>[1]) =>
      app.as.member.refused('audience.save', input);
    expect(await save({ product_id: pad })).toMatchObject({ reason: 'invalid', field: 'name' });
    expect(await save({ name: 'Nobody' })).toMatchObject({ reason: 'invalid', field: 'product_id' });
    const held = await audience({ name: 'Taken' });
    expect(await save({ audience_id: held.id, product_id: other })).toMatchObject({
      reason: 'invalid',
      field: 'product_id',
    });
    expect(await save({ product_id: pad, name: 'TAKEN' })).toMatchObject({
      reason: 'invalid',
      field: 'name',
      next: { text: expect.stringContaining(held.id) },
    });
    expect(await save({ audience_id: missing, name: 'X' })).toMatchObject({ reason: 'not_found' });
    const archived = await buildProduct(app.build, { org_id, state: 'archived' });
    expect(await save({ product_id: archived.id, name: 'X' })).toMatchObject({ reason: 'state' });
  });
});

describe('audience.confirm', () => {
  test('makes one that was taken by default the yes of the person', async () => {
    const at = app.build.at();
    const { id } = await audience({ state: 'confirmed', confirmed_at: at, defaulted_at: at });
    await app.clock.advance(1000);
    expect(await app.as.member.ok('audience.confirm', { audience_id: id })).toMatchObject({
      state: 'confirmed',
      defaulted_at: null,
      confirmed: { by: { name: 'Lin Wei' }, at: app.clock.now().toISOString() },
    });
    expect((await app.audit('audience.confirm')).at(-1)?.details).toMatchObject({ defaulted: true });
  });

  test('is the yes of a person, and its time stops', async () => {
    const { id } = await audience({ answer_by: app.build.at(3_600_000), default_action: 'accept' });
    const confirmed = await app.as.member.ok('audience.confirm', { audience_id: id });
    expect(confirmed).toMatchObject({
      state: 'confirmed',
      answer_by: null,
      default_action: null,
      defaulted_at: null,
      confirmed: { by: { name: expect.any(String) }, at: app.clock.now().toISOString() },
    });
    expect(app.fakes.jobs.of('runway.compute').length).toBeGreaterThan(0);
    const events = (await app.events()).filter(({ record_id }) => record_id === id);
    expect(events.map(({ name }) => name)).toEqual(['audience.confirm']);
    // Again: it is so already.
    expect(await app.as.member.ok('audience.confirm', { audience_id: id })).toMatchObject({
      state: 'confirmed',
    });
    expect((await app.events()).filter(({ record_id }) => record_id === id)).toHaveLength(1);
  });

  test('is refused for a product that is archived, and for an audience that is not there', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id, state: 'archived' });
    const { id } = await audience({ product_id });
    for (const name of ['audience.confirm', 'audience.remove'] as const) {
      expect(await app.as.member.refused(name, { audience_id: id })).toMatchObject({
        reason: 'state',
        next: { operation: 'product.restore' },
      });
      expect(await app.as.member.refused(name, { audience_id: missing })).toMatchObject({
        reason: 'not_found',
      });
    }
  });
});

describe('audience.remove', () => {
  test('says how many leads lose it, and keeps them', async () => {
    const { id, name } = await audience();
    const lead = await buildLead(app.build, { org_id, product_id: pad, audience_id: id });
    const asks = await app.as.member.call('audience.remove', { audience_id: id });
    expect(asks.status === 'needs_confirm' ? asks.would.what : '').toBe(
      `Removes the audience "${name}". 1 lead that was found for it stays, without an audience.`,
    );
    expect(await app.find('audiences', id)).toBeDefined();
    expect(
      await app.as.member.ok('audience.remove', { audience_id: id, reason: 'Nobody there buys' }),
    ).toEqual({ audience_id: id, product_id: pad, name, leads_kept: 1 });
    expect(await app.find('audiences', id)).toBeUndefined();
    expect(await app.find('leads', lead.id)).toMatchObject({ audience_id: null });
    expect((await app.audit('audience.remove')).at(-1)).toMatchObject({ reason: 'Nobody there buys' });
  });

  test('is refused while a campaign is for it, and names the campaign', async () => {
    const { id } = await audience();
    const of = { org_id, product_id: pad, audience_id: id };
    await buildCampaign(app.build, { ...of, name: 'Berlin studios', state: 'active' });
    const refusal = {
      reason: 'state',
      next: { text: expect.stringContaining('"Berlin studios"'), operation: 'audience.save' },
    };
    expect(await app.as.member.call('audience.remove', { audience_id: id })).toMatchObject({ refusal });
    await app.clock.advance(1000);
    await buildCampaign(app.build, { ...of, state: 'discarded' });
    expect(await app.as.member.refused('audience.remove', { audience_id: id })).toMatchObject(refusal);
    expect(await app.find('audiences', id)).toBeDefined();
  });

  test.each(['proposed', 'active', 'paused'])('is refused for a campaign that is %s', async (state) => {
    const { id } = await audience();
    await buildCampaign(app.build, { org_id, product_id: pad, audience_id: id, state });
    expect(await app.as.member.refused('audience.remove', { audience_id: id })).toMatchObject({
      reason: 'state',
    });
  });

  test.each(['finished', 'discarded'])('is no word against a campaign that is %s', async (state) => {
    const { id: product_id } = await buildProduct(app.build, { org_id, state: 'planned' });
    const { id, name } = await audience({ product_id, state: 'confirmed' });
    const of = { org_id, product_id, audience_id: id };
    const campaign = await buildCampaign(app.build, { ...of, state });
    const lead = await buildLead(app.build, of);
    const plan = await buildPlan(app.build, { org_id, product_id });
    const item = await buildPlanItem(app.build, { ...of, plan_id: plan.id });
    expect(await app.as.member.ok('audience.remove', { audience_id: id })).toMatchObject({ leads_kept: 1 });
    // The campaign keeps its words, and nothing else shows or uses the audience.
    expect(await app.find('campaigns', campaign.id)).toMatchObject({ audience_id: id, state });
    expect(await app.find('leads', lead.id)).toMatchObject({ audience_id: null });
    expect(await app.find('plan_items', item.id)).toMatchObject({ audience_id: null });
    expect(await app.as.viewer.refused('audience.get', { audience_id: id })).toMatchObject({
      reason: 'not_found',
    });
    const { items } = await app.as.viewer.ok('audience.list', { product_id, limit: 100 });
    expect(items.map((row) => row.id)).not.toContain(id);
    for (const diagram of ['relationships', 'strategy'] as const) {
      const drawn = await app.as.viewer.ok('product.diagram_get', { product_id, diagram });
      expect(JSON.stringify(drawn)).not.toContain(id);
    }
    for (const operation of ['audience.confirm', 'audience.remove'] as const) {
      expect(await app.as.member.refused(operation, { audience_id: id })).toMatchObject({
        reason: 'not_found',
      });
    }
    // Its name is free for a person, and an agent does not bring it back.
    await app.as.member.ok('product.profile_save', {
      product_id,
      one_line: 'A pad',
      audiences: [{ name }],
    });
    expect((await app.as.viewer.ok('audience.list', { product_id })).items).toEqual([]);
    const again = await app.as.member.ok('audience.save', { product_id, name });
    expect(again.id).not.toBe(id);
  });
});
