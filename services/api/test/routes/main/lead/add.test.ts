import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { buildLead, buildLeadFact, buildSuppression } from '@superseo/testing/builders/outreach';
import { buildCampaign } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { missing } from '../outreach/world.ts';

let app: TestApp;
let pad: string;
let other: string;
let audience: string;
const org_id = codonic.id;
beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
  audience = (
    await buildAudience(app.build, { org_id, product_id: pad, name: 'Studios', state: 'confirmed' })
  ).id;
});
afterAll(() => app.close());

let n = 0;
const fresh = () => {
  n += 1;
  return `found-${n}.example`;
};
const source_url = 'https://fair.example/exhibitors';
const factsOf = (leadId: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('lead_facts').selectAll().where('lead_id', '=', leadId).orderBy('claim').execute(),
  );
const briefOf = async (runId: string) =>
  JSON.stringify(
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('run_content').select('content').where('run_id', '=', runId).execute(),
    ),
  );

describe('lead.find', () => {
  test('starts one Outreach run for an audience, and answers it again while it runs', async () => {
    const product = (await buildProduct(app.build, { org_id, key: 'finding' })).id;
    const whom = await buildAudience(app.build, { org_id, product_id: product, state: 'confirmed' });
    const first = await app.as.member.ok('lead.find', { product_id: product, most: 50 });
    expect(first).toMatchObject({ audience_id: whom.id, most: 50, was_running: false });
    expect(await app.find('runs', first.run_id)).toMatchObject({
      agent_type: 'outreach',
      product_id: product,
      state: 'queued',
    });
    const brief = await briefOf(first.run_id);
    expect(brief).toContain(whom.id);
    expect(brief).toContain('find');
    expect(await app.as.member.ok('lead.find', { product_id: product })).toMatchObject({
      run_id: first.run_id,
      was_running: true,
    });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('runs')
        .set({ state: 'failed', state_reason: 'It stopped', finished_at: app.clock.now() })
        .where('id', '=', first.run_id)
        .execute(),
    );
    const next = await app.as.member.ok('lead.find', { product_id: product });
    expect(next.was_running).toBe(false);
    expect(next.run_id).not.toBe(first.run_id);
  });

  test('takes the audience of the campaign, and needs one that a person confirmed', async () => {
    const product = (await buildProduct(app.build, { org_id, key: 'campaigned' })).id;
    const refused = (input: object) => app.as.member.refused('lead.find', { product_id: product, ...input });
    expect(await refused({})).toMatchObject({ reason: 'state', next: { operation: 'audience.confirm' } });
    const proposed = await buildAudience(app.build, { org_id, product_id: product, state: 'proposed' });
    expect(await refused({ audience_id: proposed.id })).toMatchObject({ reason: 'state' });
    const one = await buildAudience(app.build, { org_id, product_id: product, state: 'confirmed' });
    await buildAudience(app.build, { org_id, product_id: product, state: 'confirmed' });
    expect(await refused({})).toMatchObject({ reason: 'invalid', field: 'audience_id' });
    expect(await refused({ audience_id: audience })).toMatchObject({
      reason: 'invalid',
      field: 'audience_id',
    });
    const campaign = await buildCampaign(app.build, { org_id, product_id: product, audience_id: one.id });
    const found = await app.as.member.ok('lead.find', { product_id: product, campaign_id: campaign.id });
    expect(found.audience_id).toBe(one.id);
    expect(await briefOf(found.run_id)).toContain(campaign.id);
    expect((await refused({ campaign_id: missing })).reason).toBe('not_found');
    const elsewhere = await buildCampaign(app.build, {
      org_id,
      product_id: pad,
      audience_id: audience,
      state: 'discarded',
    });
    expect(await refused({ campaign_id: elsewhere.id })).toMatchObject({ field: 'campaign_id' });
    const over = await buildCampaign(app.build, {
      org_id,
      product_id: product,
      audience_id: one.id,
      state: 'discarded',
    });
    expect(await refused({ campaign_id: over.id })).toMatchObject({ reason: 'state' });
    expect((await app.as.member.call('lead.find', { product_id: product, most: 51 } as never)).status).toBe(
      'refused',
    );
  });
});

describe('lead.add', () => {
  test('keeps the lead with its source, its people and its facts at Found', async () => {
    const domain = fresh();
    const answer = await app.as.member.ok('lead.add', {
      product_id: pad,
      name: 'Studio Nord',
      kind: 'editor',
      editor_type: 'blogger',
      domain: `https://www.${domain}/`,
      country: 'NO',
      source_url,
      source_note: 'Spoke to them there',
      owner_member_id: people.lin.membershipId,
      people: [
        { name: 'Mia Berg', email: `Mia@${domain}`, email_source_url: `https://${domain}/team` },
        { name: 'Bo Lie', is_primary: true, timezone: 'Europe/Oslo' },
      ],
      facts: [
        {
          claim: 'It writes about print',
          evidence: { quote: 'We write about print.', source: `https://${domain}/about` },
          used_for: 'trait',
        },
      ],
    });
    expect(answer.was_there).toBe(false);
    expect(answer.lead).toMatchObject({
      name: 'Studio Nord',
      kind: 'editor',
      editor_type: 'blogger',
      domain,
      stage: 'found',
      source: { kind: 'person', url: source_url, referred_from: null },
      owner: { name: 'Lin Wei' },
      person: { name: 'Bo Lie', has_address: false },
      why: { claim: 'It writes about print' },
    });
    const { lead } = answer;
    const whole = await app.as.viewer.ok('lead.get', { lead_id: lead.id });
    expect(whole.people.map(({ name, email, is_primary }) => [name, email, is_primary])).toEqual([
      ['Bo Lie', null, true],
      ['Mia Berg', `mia@${domain}`, false],
    ]);
    expect(whole.events).toMatchObject([
      {
        kind: 'found',
        to_stage: 'found',
        actor_kind: 'person',
        by: { name: 'Lin Wei' },
        note: 'Spoke to them there',
      },
    ]);
    expect(whole.added.by).toMatchObject({ name: 'Lin Wei' });
    expect((await app.events()).findLast(({ name }) => name === 'lead.found')).toMatchObject({
      record_id: lead.id,
      state_after: 'found',
    });
  });

  test('is not added twice: what was read about it now is kept with the first', async () => {
    const domain = fresh();
    const base = { product_id: pad, name: 'Studio Twice', domain, source_url };
    const page = `https://${domain}/team`;
    const fact = (claim: string, read_at?: string) => ({
      claim,
      evidence: { source: page, ...(read_at === undefined ? {} : { read_at }) },
      used_for: 'trait' as const,
      criterion: 'Fewer than ten people',
      result: 'met' as const,
    });
    const first = await app.as.member.ok('lead.add', {
      ...base,
      facts: [fact('It has 4 people', '2027-01-02T09:00:00Z')],
    });
    // The page says the same still: a new day.
    const again = await app.as.member.ok('lead.add', { ...base, facts: [fact('It has  4 people')] });
    expect(again).toMatchObject({ was_there: true, lead: { id: first.lead.id } });
    expect(await factsOf(first.lead.id)).toMatchObject([{ read_at: app.clock.now(), changed_at: null }]);
    // Nothing is new.
    const events = (await app.events()).length;
    await app.as.member.ok('lead.add', { ...base, facts: [fact('It has 4 people', '2027-01-02T09:00:00Z')] });
    expect(await app.events()).toHaveLength(events);
    // The page says something else: the old fact is marked, and stays.
    const { id } = (await factsOf(first.lead.id))[0] as { id: string };
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('lead_facts')
        .set({ read_at: new Date('2027-01-03T09:00:00Z') })
        .where('id', '=', id)
        .execute(),
    );
    await app.as.member
      .ok('lead.add', { ...base, domain: null, facts: [fact('It has 6 people')] })
      .then(({ was_there }) => expect(was_there, 'by its name').toBe(true));
    expect(await factsOf(first.lead.id)).toMatchObject([
      { claim: 'It has 4 people', changed_at: app.clock.now() },
      { claim: 'It has 6 people', changed_at: null },
    ]);
    // The same organization can be a lead of two products.
    expect((await app.as.member.ok('lead.add', { ...base, product_id: other })).was_there).toBe(false);
  });

  test('a lead that was there takes what it did not say yet, and says what it keeps', async () => {
    const domain = fresh();
    const base = { product_id: pad, source_note: 'Met at the fair' };
    const first = await app.as.member.ok('lead.add', { ...base, name: 'Thrice Studio' });
    expect(first.not_taken).toEqual([]);
    app.clock.advance(1000);
    const second = await app.as.member.ok('lead.add', {
      ...base,
      name: 'thrice studio',
      domain,
      country: 'NO',
      source_url,
      source_note: 'Wrote in the forum',
      owner_member_id: people.lin.membershipId,
      audience_id: audience,
    });
    expect(second).toMatchObject({
      was_there: true,
      not_taken: [],
      lead: {
        id: first.lead.id,
        domain,
        country: 'NO',
        source: { url: source_url },
        owner: { name: 'Lin Wei' },
        audience: { id: audience },
      },
    });
    // Known by its domain now, under another name.
    const third = await app.as.member.ok('lead.add', {
      ...base,
      name: 'Thrice Studio AS',
      domain,
      country: 'SE',
      kind: 'partner',
    });
    expect(third).toMatchObject({
      was_there: true,
      not_taken: ['country', 'name', 'kind'],
      lead: { id: first.lead.id, name: 'Thrice Studio', country: 'NO', kind: 'buyer' },
    });
    const { events } = await app.as.viewer.ok('lead.get', { lead_id: first.lead.id });
    expect(events.map(({ kind, note }) => [kind, note])).toEqual([
      ['found', 'Met at the fair'],
      ['note', 'Wrote in the forum'],
    ]);
  });

  test('the lead with the domain is the same one, before an older one with the name alone', async () => {
    const domain = fresh();
    await buildLead(app.build, { org_id, product_id: pad, name: 'Two Names', domain: null });
    app.clock.advance(1000);
    const known = await buildLead(app.build, { org_id, product_id: pad, name: 'Known by site', domain });
    const { lead } = await app.as.member.ok('lead.add', {
      product_id: pad,
      name: 'Two Names',
      domain,
      source_url,
    });
    expect(lead.id).toBe(known.id);
  });

  test('a run gives its audience, a campaign gives its own, and a referred lead is what the first one is', async () => {
    const { run_id } = await app.as.member.ok('lead.find', { product_id: pad, audience_id: audience });
    const agent = await app.platformAgent('supervisor', { productId: pad });
    const found = await agent.ok('lead.add', {
      product_id: pad,
      campaign_id: null,
      run_id,
      source: 'found',
      source_url,
      name: 'Found Studio',
      kind: 'partner',
      domain: null,
      facts: [
        {
          claim: 'It builds sites',
          evidence: { quote: '', from: 'page', source: source_url, read_at: '2027-01-12T09:00:00Z' },
          used_for: 'signal',
          criterion: null,
          result: null,
        },
      ],
    });
    expect(found.lead).toMatchObject({ audience: { id: audience }, source: { kind: 'found' } });
    const event = (await app.as.viewer.ok('lead.get', { lead_id: found.lead.id })).events[0];
    expect(event).toMatchObject({ kind: 'found', actor_kind: 'agent', run_id });

    const referred = await agent.ok('lead.add', {
      product_id: pad,
      campaign_id: null,
      source: 'referred',
      referred_from_lead_id: found.lead.id,
      name: 'Ola of Found Studio',
    });
    expect(referred.lead).toMatchObject({
      kind: 'partner',
      source: { kind: 'referred', referred_from: { id: found.lead.id, name: 'Found Studio' } },
    });

    const campaign = await buildCampaign(app.build, { org_id, product_id: pad, audience_id: audience });
    const { lead } = await app.as.member.ok('lead.add', {
      product_id: pad,
      name: fresh(),
      campaign_id: campaign.id,
      source: 'conversation',
      source_note: 'They wrote in the forum',
    });
    expect(lead).toMatchObject({ campaign: { id: campaign.id }, audience: { id: audience } });
  });

  test('refuses a lead that says nothing of where it comes from, or what does not fit together', async () => {
    const refused = (input: object) =>
      app.as.member.refused('lead.add', { product_id: pad, name: fresh(), source_url, ...input });
    expect(await refused({ source_url: null })).toMatchObject({ reason: 'invalid', field: 'source_url' });
    await app.as.member.ok('lead.add', {
      product_id: pad,
      name: fresh(),
      people: [{ name: 'An old friend', known_contact: true }],
    });
    expect(await refused({ source: 'found' })).toMatchObject({ field: 'source' });
    expect(await refused({ source: 'found', run_id: missing })).toMatchObject({ reason: 'not_found' });
    const { run_id } = await app.as.member.ok('lead.find', { product_id: pad, audience_id: audience });
    expect(await refused({ source: 'found', run_id, source_url: null })).toMatchObject({
      field: 'source_url',
    });
    expect(await refused({ product_id: other, run_id })).toMatchObject({ reason: 'not_found' });
    expect(await refused({ source: 'referred' })).toMatchObject({ field: 'referred_from_lead_id' });
    const theirs = await buildLead(app.build, { org_id, product_id: other });
    expect(await refused({ referred_from_lead_id: theirs.id })).toMatchObject({
      field: 'referred_from_lead_id',
    });
    expect(await refused({ source: 'referred', referred_from_lead_id: theirs.id })).toMatchObject({
      field: 'referred_from_lead_id',
    });
    expect(await refused({ editor_type: 'journalist' })).toMatchObject({ field: 'editor_type' });
    expect(await refused({ domain: 'no domain' })).toMatchObject({ field: 'domain' });
    expect((await refused({ owner_member_id: missing })).reason).toBe('not_found');
    expect(
      await refused({
        facts: [{ claim: 'They told me', evidence: { source: 'a talk' }, used_for: 'trait' }],
      }),
    ).toMatchObject({ field: 'facts.0.evidence.source' });
    const twice = { name: 'Mia', email: 'mia@twice.example', email_source_url: 'https://twice.example' };
    expect(await refused({ people: [twice, { ...twice, name: 'Mia B' }] })).toMatchObject({
      field: 'people.1.email',
    });
    const archived = await buildProduct(app.build, { org_id, state: 'archived' });
    expect(await refused({ product_id: archived.id })).toMatchObject({ reason: 'state' });
  });

  test('refuses whoever is on the do-not-contact list', async () => {
    const domain = fresh();
    await buildSuppression(app.build, { org_id, kind: 'domain', value: domain });
    const refused = (input: object) =>
      app.as.member.refused('lead.add', { product_id: pad, name: fresh(), source_url, ...input });
    expect(await refused({ domain: `mail.${domain}` })).toMatchObject({
      reason: 'guardrail',
      field: 'do_not_contact',
    });
    expect(
      await refused({ people: [{ name: 'Mia', email: `mia@${domain}`, email_source_url: source_url }] }),
    ).toMatchObject({ reason: 'guardrail', field: 'do_not_contact' });
  });
});

describe('lead.import', () => {
  test('takes the rows that have a source, and says of each other one why not', async () => {
    const [good, there, listed] = [fresh(), fresh(), fresh()];
    await buildLead(app.build, { org_id, product_id: pad, name: 'There already', domain: there });
    await buildSuppression(app.build, { org_id, kind: 'domain', value: listed });
    const answer = await app.as.member.ok('lead.import', {
      product_id: pad,
      leads: [
        {
          name: 'Good Studio',
          domain: good,
          source_url,
          people: [{ name: 'Without a page', email: `a@${good}` }],
        },
        { name: 'No source', domain: fresh() },
        { name: 'Known', domain: there, source_url },
        { name: 'Listed', domain: listed, source_url },
        { name: 'Good again', domain: good, source_url },
      ],
    });
    expect(answer).toMatchObject({
      added: [{ name: 'Good Studio' }],
      were_there: [{ name: 'There already', not_taken: ['source_url', 'name'] }],
      not_added: [
        { row: 1, name: 'No source' },
        { row: 3, name: 'Listed' },
      ],
      without_source: [{ name: 'Without a page' }],
    });
    const id = answer.added[0]?.id ?? '';
    expect(await app.find('leads', id)).toMatchObject({ source: 'import', stage: 'found' });
    const audit = JSON.stringify((await app.audit('lead.import')).at(-1));
    expect(audit).toContain('"not_added":2');
  });

  test('refuses a list of which nothing can be taken, and one that is too long', async () => {
    const nobody = { name: 'No source' };
    expect(await app.as.member.refused('lead.import', { product_id: pad, leads: [nobody] })).toMatchObject({
      reason: 'invalid',
      field: 'leads',
    });
    const leads = Array.from({ length: 51 }, () => ({ name: fresh(), source_url }));
    expect((await app.as.member.refused('lead.import', { product_id: pad, leads })).reason).toBe('invalid');
  });
});

test('a fact that somebody took out is not found again by its claim', async () => {
  const domain = fresh();
  const lead = await buildLead(app.build, { org_id, product_id: pad, domain });
  const page = `https://${domain}`;
  await buildLeadFact(app.build, {
    org_id,
    lead_id: lead.id,
    claim: 'Gone',
    source_url: page,
    removed_at: app.clock.now(),
  });
  await app.as.member.ok('lead.add', {
    product_id: pad,
    name: 'x',
    domain,
    source_url: page,
    facts: [{ claim: 'Gone', evidence: { source: page }, used_for: 'observation' }],
  });
  expect((await factsOf(lead.id)).map(({ removed_at }) => removed_at === null).sort()).toEqual([false, true]);
});
