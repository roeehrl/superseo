import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { buildRun, buildRunContent, buildRunStep } from '@superseo/testing/builders/knowledge_agents';
import { buildFile } from '@superseo/testing/builders/mcp_events_platform';
import {
  buildLead,
  buildLeadFact,
  buildLeadPerson,
  buildSuppression,
} from '@superseo/testing/builders/outreach';
import { buildAudience, buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { complete, mailVenue, missing, noteDraft, started } from '../outreach/world.ts';
import { answerDraft, asking, running } from '../thread/world.ts';
import { eventsOf, idsUnder, linesOf } from './world.ts';

let app: TestApp;
let pad: string;
let other: string;
let email: string;
let audience_id: string;
const org_id = codonic.id;
const traits = ['Builds sites for clients', 'Fewer than ten people'];
beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
  email = (await mailVenue(app)).id;
  audience_id = (
    await buildAudience(app.build, {
      org_id,
      product_id: pad,
      state: 'confirmed',
      traits,
      disqualifiers: ['Sells its own editor'],
    })
  ).id;
});
afterAll(() => app.close());

const lead = (values: object = {}) =>
  buildLead(app.build, { org_id, product_id: pad, audience_id, ...values });
const page = 'https://studio.example/about';
type Result = 'met' | 'not_met' | 'unknown';
const said = (
  criterion: string | null,
  result: Result | null,
  used_for: 'trait' | 'disqualifier' | 'signal' | 'observation',
) => ({
  claim: `It says so: ${criterion ?? 'something'}`,
  evidence: { quote: 'Four of us build sites for shops.', from: 'page', source: page },
  used_for,
  criterion,
  result,
});
const allTraits = traits.map((one) => said(one.toUpperCase(), 'met', 'trait'));
let n = 0;
const contact = (values: object = {}) => {
  n += 1;
  return {
    route: 'email' as const,
    address: `Hello@q${n}.example`,
    source_url: 'https://studio.example/contact',
    shown_as: 'contact_page' as const,
    name: 'Eva Strand' as string | null,
    role: 'Owner' as string | null,
    ...values,
  };
};
const qualify = (lead_id: string, input: object = {}) =>
  app.as.member.ok('lead.qualify', { lead_id, ...input });

describe('lead.qualify', () => {
  test('moves it when every trait has a dated fact and somebody has a published address', async () => {
    const { id } = await lead({ name: 'Studio Fjord' });
    const done = await qualify(id, {
      kind: 'partner',
      fit_summary: 'They hand sites over to shops.',
      facts: allTraits,
      contact: contact(),
    });
    expect(done).toMatchObject({
      qualified: true,
      lacks: [],
      facts: { added: 2, renewed: 0, changed: 0 },
      lead: { stage: 'qualified', kind: 'partner', fit: { score: 100 } },
    });
    expect(await app.find('leads', id)).toMatchObject({ fit_summary: 'They hand sites over to shops.' });
    const [personId = ''] = await idsUnder(app, 'lead_people', id);
    expect(await app.find('lead_people', personId)).toMatchObject({
      name: 'Eva Strand',
      role: 'Owner',
      email: `hello@q${n}.example`,
      email_source_url: 'https://studio.example/contact',
      is_primary: true,
    });
    expect((await linesOf(app, id)).at(-1)).toMatchObject({ kind: 'qualified', details: { fit_score: 100 } });
    expect(await eventsOf(app, id)).toEqual(['lead.qualified']);
  });

  test('keeps what was read and says what is missing', async () => {
    const { id } = await lead();
    const [first] = allTraits;
    expect(await qualify(id, { facts: [first] })).toMatchObject({
      qualified: false,
      lacks: [
        { what: 'trait', criterion: traits[1] },
        { what: 'address', criterion: null },
      ],
      lead: { stage: 'found', fit: { score: 50 } },
    });
    expect(await idsUnder(app, 'lead_facts', id)).toHaveLength(1);
    // With only the address missing, the next step says so, until there is one.
    expect(await qualify(id, { facts: allTraits })).toMatchObject({
      lacks: [{ what: 'address', criterion: null }],
      lead: { next_step: { text: 'No public address' } },
    });
    expect(await qualify(id, { contact: contact() })).toMatchObject({
      qualified: true,
      lead: { stage: 'qualified', next_step: null },
    });
  });

  test('a disqualifier holds, whoever named it, and the newest page counts', async () => {
    const { id } = await lead();
    const full = { facts: allTraits, contact: contact() };
    const ruled = await qualify(id, {
      ...full,
      facts: [...allTraits, said('sells its own editor', 'met', 'disqualifier')],
    });
    expect(ruled.lacks).toEqual([{ what: 'disqualifier', criterion: 'Sells its own editor' }]);
    app.clock.advance(60_000);
    const cleared = said('Sells its own editor', 'not_met', 'disqualifier');
    expect(await qualify(id, { facts: [{ ...cleared, claim: 'It stopped selling it' }] })).toMatchObject({
      qualified: true,
    });
    const found = (await lead()).id;
    const own = { ...said(null, 'met', 'disqualifier'), claim: 'It is a competitor' };
    expect((await qualify(found, { facts: [...allTraits, own], contact: contact() })).lacks).toEqual([
      { what: 'disqualifier', criterion: 'It is a competitor' },
    ]);
  });

  test('takes no address that was guessed or came from a commit', async () => {
    for (const shown_as of ['guessed', 'commit'] as const) {
      const { id } = await lead();
      const done = await qualify(id, { facts: allTraits, contact: contact({ shown_as }) });
      expect(done.lacks).toEqual([{ what: 'address', criterion: null }]);
      expect(await idsUnder(app, 'lead_people', id)).toEqual([]);
    }
  });

  test('gives the address to the person who has none, and asks for none in a project', async () => {
    const { id } = await lead();
    const mia = await buildLeadPerson(app.build, {
      org_id,
      lead_id: id,
      is_primary: true,
      email: null,
      email_source_url: null,
    });
    await qualify(id, { facts: allTraits, contact: contact({ name: null, role: null }) });
    expect((await app.find('lead_people', mia.id))?.email).toBe(`hello@q${n}.example`);
    const project = (await lead({ kind: 'maintainer' })).id;
    expect(await qualify(project, { facts: allTraits, contact: { route: 'project_channel' } })).toMatchObject(
      { qualified: true },
    );
  });

  test('an address without a name is nobody in particular, and does not make a lead Qualified', async () => {
    const { id } = await lead({ name: 'Studio Vik' });
    const info = contact({ name: null, role: null });
    expect(await qualify(id, { facts: allTraits, contact: info })).toMatchObject({
      qualified: false,
      lacks: [{ what: 'role', criterion: null }],
      lead: { stage: 'found', next_step: null },
    });
    const [personId = ''] = await idsUnder(app, 'lead_people', id);
    expect((await app.find('lead_people', personId))?.name).toBe('');
    // The same address with a name is the same row, and then it is somebody.
    const named = await qualify(id, { contact: { ...info, name: 'Eva Strand', role: 'Owner' } });
    expect(named).toMatchObject({ qualified: true, lead: { stage: 'qualified' } });
    expect(await idsUnder(app, 'lead_people', id)).toEqual([personId]);
    expect(await app.find('lead_people', personId)).toMatchObject({ name: 'Eva Strand', role: 'Owner' });
  });

  test('somebody in a role that the audience wants has to be reachable', async () => {
    const whom = await buildAudience(app.build, {
      org_id,
      product_id: pad,
      state: 'confirmed',
      traits,
      roles: ['Owner', 'Head of studio'],
    });
    const { id } = await lead({ audience_id: whom.id });
    // One in the role without an address, and one with an address in another role.
    await buildLeadPerson(app.build, {
      org_id,
      lead_id: id,
      role: 'Owner',
      email: null,
      email_source_url: null,
    });
    const intern = await qualify(id, { facts: allTraits, contact: contact({ role: 'Intern' }) });
    expect(intern.lacks).toEqual([{ what: 'role', criterion: 'Owner, Head of studio' }]);
    const refused = await app.as.member.refused('lead.qualify', { lead_id: id });
    expect(refused.next?.text).toContain('Owner, Head of studio');
    const head = await qualify(id, { contact: contact({ name: 'Bo Lie', role: ' head of Studio ' }) });
    expect(head).toMatchObject({ qualified: true, lacks: [] });
    expect(await idsUnder(app, 'lead_people', id)).toHaveLength(3);
  });

  test('gives a named address to that person, and not to whoever comes first', async () => {
    const { id } = await lead();
    const values = { org_id, lead_id: id, email: null, email_source_url: null };
    const mia = await buildLeadPerson(app.build, { ...values, name: 'Mia Berg', is_primary: true });
    const eva = await buildLeadPerson(app.build, { ...values, name: 'eva strand', role: null });
    await qualify(id, { facts: allTraits, contact: contact() });
    expect((await app.find('lead_people', mia.id))?.email).toBeNull();
    expect(await app.find('lead_people', eva.id)).toMatchObject({
      email: `hello@q${n}.example`,
      role: 'Owner',
      name: 'eva strand',
    });
  });

  test('a recent signal raises the score, and settles no trait', async () => {
    const { id } = await lead();
    const signal = (claim: string, read_at?: string, result: Result | null = null) => ({
      ...said(null, result, 'signal'),
      claim,
      evidence: { ...said(null, null, 'signal').evidence, ...(read_at === undefined ? {} : { read_at }) },
    });
    const [first] = allTraits;
    const facts = [
      first,
      signal('It opened a second office'),
      signal('It looks for a designer'),
      // Read too long ago, and one that turned out not to hold.
      signal('It moved', '2026-10-01T09:00:00Z'),
      signal('It asked in a forum', undefined, 'not_met'),
    ];
    expect(await qualify(id, { facts, contact: contact() })).toMatchObject({
      qualified: false,
      lacks: [{ what: 'trait', criterion: traits[1] }],
      lead: { fit: { score: 60 } },
    });
    // It is a share of 100 all the same.
    expect((await qualify(id, { facts: allTraits })).lead.fit.score).toBe(100);
  });

  test('without an audience one public fact is the reason', async () => {
    const { id } = await lead({ audience_id: null });
    expect(await qualify(id, { contact: contact() })).toMatchObject({
      lacks: [{ what: 'reason', criterion: null }],
      lead: { fit: { score: null } },
    });
    expect((await qualify(id, { facts: [said(null, null, 'signal')] })).qualified).toBe(true);
  });

  test('refuses one that is not ready when nothing was brought, and a closed one', async () => {
    const { id } = await lead();
    const refused = await app.as.member.refused('lead.qualify', { lead_id: id });
    expect(refused).toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining(traits[0] ?? '') },
    });
    const closed = (await lead({ stage: 'closed', closed_reason: 'lost' })).id;
    expect(await app.as.member.refused('lead.qualify', { lead_id: closed })).toMatchObject({
      reason: 'state',
      next: { operation: 'lead.reopen' },
    });
    const listed = await lead();
    await buildLeadPerson(app.build, { org_id, lead_id: listed.id, email: 'no@listed.example' });
    await buildSuppression(app.build, { org_id, value: 'no@listed.example' });
    expect((await qualify(listed.id, { facts: allTraits })).lacks).toEqual([
      { what: 'address', criterion: null },
    ]);
  });

  test('reads a lead past Found again, and does not move it', async () => {
    const { id } = await lead({ stage: 'replied', kind: 'buyer' });
    expect(await qualify(id, { kind: 'partner', facts: allTraits })).toMatchObject({
      lead: { stage: 'replied', kind: 'buyer', fit: { score: 100 } },
      facts: { added: 2 },
    });
    app.clock.advance(60_000);
    expect(await qualify(id, { facts: allTraits })).toMatchObject({ facts: { added: 0, renewed: 2 } });
    expect(await eventsOf(app, id)).not.toContain('lead.qualified');
  });

  const factsUnder = async (id: string) =>
    Object.fromEntries(
      await Promise.all(
        (await idsUnder(app, 'lead_facts', id)).map(async (one) => {
          const row = await app.find('lead_facts', one);
          return [row?.claim, row] as const;
        }),
      ),
    );
  const about = (claim: string, criterion: string | null = null) => ({
    ...said(criterion, criterion === null ? null : 'met', criterion === null ? 'observation' : 'trait'),
    claim,
  });

  test('after lead.refresh each fact has a new day or is marked as changed', async () => {
    const { id } = await lead();
    const first = [about('It has a blog'), about('It has 4 people', traits[1]), about('It works in Oslo')];
    await qualify(id, { facts: first });
    app.clock.advance(60_000);
    const { run_id } = await app.as.member.ok('lead.refresh', { lead_id: id });
    const agent = await app.platformAgent('supervisor', { productId: pad });
    // One in the same words, one in others, and one that the pages do not say any more.
    const done = await agent.ok('lead.qualify', {
      lead_id: id,
      run_id,
      facts: [about('It has a blog'), about('It has 14 people', traits[1])] as never,
    });
    expect(done.facts).toEqual({ added: 1, renewed: 1, changed: 2 });
    expect(await factsUnder(id)).toMatchObject({
      'It has a blog': { read_at: app.clock.now(), changed_at: null },
      'It has 4 people': { changed_at: app.clock.now() },
      'It has 14 people': { changed_at: null },
      'It works in Oslo': { changed_at: app.clock.now() },
    });
  });

  /** A run of the Outreach agent that reads this lead, which nobody asked for with `lead.refresh`. */
  async function readingRun(lead_id: string) {
    const run = await buildRun(app.build, { org_id, product_id: pad, agent_type: 'outreach' });
    await buildRunContent(app.build, {
      org_id,
      run_id: run.id,
      content: JSON.stringify({ request: { mode: 'qualify', brief: { lead_id, audience_id } } }),
    });
    return run.id;
  }

  test('the first qualification leaves what the search found, and a later reading does not', async () => {
    const { id } = await lead();
    await buildLeadFact(app.build, { org_id, lead_id: id, claim: 'It was at the fair' });
    const facts = allTraits;
    const once = { lead_id: id, run_id: await readingRun(id), facts, contact: contact() };
    expect(await app.as.member.ok('lead.qualify', once)).toMatchObject({
      qualified: true,
      facts: { added: 2, changed: 0 },
    });
    // By hand, nothing is said of what is not brought. Nor by a run that read nothing.
    expect((await qualify(id, { facts: [about('It is ours')] })).facts.changed).toBe(0);
    const empty = await app.as.member.ok('lead.qualify', { lead_id: id, run_id: await readingRun(id) });
    expect(empty.facts.changed).toBe(0);
    app.clock.advance(60_000);
    const again = await app.as.member.ok('lead.qualify', { ...once, run_id: await readingRun(id) });
    expect(again.facts).toEqual({ added: 0, renewed: 2, changed: 2 });
    expect((await factsUnder(id))['It was at the fair']?.changed_at).toEqual(app.clock.now());
    expect(await app.as.member.refused('lead.qualify', { ...once, run_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('the supervisor hands over what a run of its product read', async () => {
    const { id } = await lead();
    const agent = await app.platformAgent('supervisor', { productId: pad });
    const input = { lead_id: id, facts: allTraits, contact: contact() };
    expect((await agent.ok('lead.qualify', input)).qualified).toBe(true);
    // An address that nobody may use is left out, and what the run read is kept. A person is told.
    const next = { ...input, lead_id: (await lead()).id, contact: contact() };
    await buildSuppression(app.build, { org_id, value: next.contact.address.toLowerCase() });
    expect(await agent.ok('lead.qualify', next)).toMatchObject({
      qualified: false,
      lacks: [{ what: 'address', criterion: null }],
      facts: { added: 2 },
    });
    expect(await app.as.member.refused('lead.qualify', next)).toMatchObject({
      reason: 'guardrail',
      field: 'do_not_contact',
    });
    const stranger = await app.platformAgent('supervisor', { productId: other });
    expect((await stranger.call('lead.qualify', input)).status).toBe('refused');
  });
});

describe('the capture of a fact', () => {
  /** A run that opened the page, and saw another one only as the extract of a search. */
  async function reading() {
    const run = await buildRun(app.build, {
      org_id,
      product_id: pad,
      agent_type: 'outreach',
      state: 'running',
    });
    const step = async (operation: string, source: string, text: string) => {
      const { id: step_id } = await buildRunStep(app.build, {
        org_id,
        run_id: run.id,
        kind: 'tool_call',
        state: 'done',
        name: operation,
        operation,
      });
      const outside = [{ from: 'studio.example', source, read_at: app.clock.now().toISOString(), text }];
      await buildRunContent(app.build, {
        org_id,
        run_id: run.id,
        step_id,
        direction: 'output',
        kind: 'tool_output',
        content: JSON.stringify({ answer: { status: 'ok', data: {}, outside }, text: '', outside: true }),
      });
    };
    await step('browser.fetch', `${page}/`, 'About us. Four of us build sites for shops.');
    await step('browser.search', 'https://studio.example/team', 'Only the extract');
    return run.id;
  }
  test('is the page as the run opened it, one file for all the facts that it holds', async () => {
    const { id } = await lead();
    const run_id = await reading();
    const agent = await app.platformAgent('supervisor', { productId: pad });
    const [first, second] = allTraits;
    const elsewhere = { ...said(null, null, 'signal'), evidence: { source: 'https://studio.example/team' } };
    if (first === undefined || second === undefined) throw new Error('Two traits');
    await agent.ok('lead.qualify', { lead_id: id, run_id, facts: [first, second, elsewhere] });
    const { facts } = await app.as.viewer.ok('lead.get', { lead_id: id });
    const of = (source: string) =>
      facts.filter((one) => one.source_url === source).map((one) => one.capture_file_id);
    const [one, two] = of(page);
    expect(one).toEqual(expect.any(String));
    expect(two).toBe(one);
    // The extract of a search is no reading of the page.
    expect(of('https://studio.example/team')).toEqual([null]);
    const file = await app.find('files', one ?? '');
    expect(file).toMatchObject({ kind: 'capture', state: 'ready', product_id: pad, run_id });
    const stored = await app.fakes.files.files.get(String(file?.r2_key));
    const parts: Uint8Array[] = [];
    for await (const part of stored?.body ?? []) parts.push(part);
    expect(Buffer.concat(parts).toString()).toContain('Four of us build sites for shops.');

    // It goes with the last fact that stands on it, and with the lead.
    const [a, b] = facts.filter((fact) => fact.source_url === page).map((fact) => fact.id);
    await app.as.member.ok('lead.fact_remove', { fact_id: a ?? '' });
    expect(await app.find('files', one ?? '')).toMatchObject({ state: 'ready' });
    await app.as.member.ok('lead.fact_remove', { fact_id: b ?? '' });
    expect(await app.find('files', one ?? '')).toMatchObject({ state: 'deleted' });
  });

  test('may be a picture that the caller names, of this product and ready', async () => {
    const { id } = await lead();
    const file = (values: object = {}) =>
      buildFile(app.build, {
        org_id,
        kind: 'upload',
        state: 'ready',
        size_bytes: 10,
        ready_at: app.clock.now(),
        product_id: pad,
        ...values,
      });
    const [fact] = allTraits;
    if (fact === undefined) throw new Error('A trait');
    const input = async (capture_file_id: string) => ({ lead_id: id, facts: [{ ...fact, capture_file_id }] });
    const good = await file();
    for (const [values, reason] of [
      [{ product_id: other }, 'not_found'],
      [{ kind: 'export' }, 'invalid'],
      [{ state: 'preparing', ready_at: null, size_bytes: null }, 'state'],
    ] as const)
      expect(await app.as.member.refused('lead.qualify', await input((await file(values)).id))).toMatchObject(
        { reason },
      );
    await app.as.member.ok('lead.qualify', await input(good.id));
    const { facts } = await app.as.viewer.ok('lead.get', { lead_id: id });
    expect(facts.map((one) => one.capture_file_id)).toEqual([good.id]);
    await app.as.admin.ok('lead.delete', { lead_id: id });
    expect(await app.find('files', good.id)).toMatchObject({ state: 'deleted' });
  });
});

describe('lead.fact_remove', () => {
  const remove = (fact_id: string, input: object = {}) =>
    app.as.member.ok('lead.fact_remove', { fact_id, ...input });

  test('takes the fact away once, and measures the lead again', async () => {
    const { id } = await lead({ fit_score: 50 });
    const fact = await buildLeadFact(app.build, {
      org_id,
      lead_id: id,
      used_for: 'trait',
      criterion: traits[0],
      result: 'met',
    });
    expect(await remove(fact.id, { reason: 'It is about another studio' })).toEqual({
      fact_id: fact.id,
      lead_id: id,
      messages_held: 0,
      sequences_returned: [],
      drafts_stale: [],
    });
    expect(await app.find('lead_facts', fact.id)).toMatchObject({ removed_at: app.clock.now() });
    expect((await app.find('leads', id))?.fit_score).toBe(0);
    expect((await app.audit('lead.fact_remove')).at(-1)).toMatchObject({
      reason: 'It is about another studio',
    });
    await remove(fact.id);
    expect(await app.as.member.refused('lead.fact_remove', { fact_id: missing })).toMatchObject({
      reason: 'not_found',
    });
    const agent = await app.platformAgent('supervisor', { productId: other });
    expect((await agent.call('lead.fact_remove', { fact_id: fact.id })).status).toBe('refused');
  });

  test('a running sequence whose message rests on it goes back to Draft', async () => {
    const own = await started(app, pad);
    const [first] = own.studios;
    const done = await remove(first?.fact.id ?? '');
    expect(done).toMatchObject({ messages_held: 1, sequences_returned: [own.id] });
    expect(await app.find('sequences', own.id)).toMatchObject({ state: 'draft', approval_id: null });
    expect(await eventsOf(app, own.id)).toContain('sequence.returned');
    // Nothing leaves before the sentence is written anew.
    expect((await app.as.member.call('outreach.sequence_start', { sequence_id: own.id })).status).toBe(
      'refused',
    );
  });

  test('a sequence that waits for its yes loses the request', async () => {
    const own = await complete(app, pad);
    const asked = await app.as.member.call('outreach.sequence_start', { sequence_id: own.id });
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    expect((await remove(own.studios[0]?.fact.id ?? '')).sequences_returned).toEqual([own.id]);
    expect((await app.find('approvals', asked.approval.id))?.state).toBe('cancelled');
    expect((await app.find('sequences', own.id))?.state).toBe('draft');
  });

  test.each(['paused', 'paused_itself'] as const)(
    'a sequence that is %s goes back to Draft too',
    async (state) => {
      const own = await started(app, pad, { people: 4 });
      const [first, second, third, fourth] = own.studios.map(({ enrollment_id }) => enrollment_id);
      const holds = [
        [second, 'sequence_stopped_itself'],
        [third, 'mailbox_stopped'],
        [fourth, 'out_of_office'],
      ] as const;
      await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
        await trx
          .updateTable('sequences')
          .set({ state, paused_at: app.clock.now(), state_reason: 'It was paused' })
          .where('id', '=', own.id)
          .execute();
        for (const [id = '', held_reason] of holds) {
          await trx
            .updateTable('sequence_enrollments')
            .set({ state: 'held', held_reason, held_until: app.build.at(3_600_000) })
            .where('id', '=', id)
            .execute();
        }
      });
      expect(await remove(own.studios[0]?.fact.id ?? '')).toMatchObject({
        messages_held: 1,
        sequences_returned: [own.id],
      });
      expect(await app.find('sequences', own.id)).toMatchObject({
        state: 'draft',
        approval_id: null,
        paused_at: null,
        state_reason: 'A fact that it rests on was taken away. It needs a new approval.',
      });
      expect(await eventsOf(app, own.id)).toContain('sequence.returned');
      const stands = async (id = '') => {
        const row = await app.find('sequence_enrollments', id);
        return [row?.state, row?.held_reason];
      };
      expect(await stands(first)).toEqual(['scheduled', null]);
      expect(await stands(second)).toEqual(['scheduled', null]);
      expect(await stands(third)).toEqual(['held', 'mailbox_stopped']);
      expect(await stands(fourth)).toEqual(['held', 'out_of_office']);
      // It cannot be resumed as it was, and not be started before the sentence is written anew.
      const { status } = await app.as.member.call('outreach.sequence_resume', { sequence_id: own.id });
      expect(status).toBe('refused');
      expect((await app.as.member.call('outreach.sequence_start', { sequence_id: own.id })).status).toBe(
        'refused',
      );
    },
  );

  test.each(['drafting', 'flagged', 'ready', 'waiting_approval', 'approved'] as const)(
    'an answer that is %s and states it is stale',
    async (state) => {
      const one = await asking(app, pad, await running(app, pad));
      const fact = await buildLeadFact(app.build, { org_id, lead_id: one.lead.id });
      const { draft, version } = await answerDraft(app, pad, email, one, { draft: { state } });
      await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .updateTable('draft_versions')
          .set({ facts_used: JSON.stringify([{ lead_fact_id: fact.id }]) })
          .where('id', '=', version.id)
          .execute(),
      );
      expect((await remove(fact.id)).drafts_stale).toEqual([draft.id]);
      expect((await app.find('drafts', draft.id))?.state).toBe('stale');
    },
  );

  test('an answer and a note that state it are stale, and their requests withdrawn', async () => {
    const world = await running(app, pad);
    const one = await asking(app, pad, world);
    const fact = await buildLeadFact(app.build, { org_id, lead_id: one.lead.id });
    const answer = await answerDraft(app, pad, email, one);
    const note = await noteDraft(app, pad, email);
    const uses = JSON.stringify([{ lead_fact_id: fact.id }]);
    for (const { draft } of [answer, note]) {
      await app.build.row('draft_versions', {
        org_id,
        draft_id: draft.id,
        version: 2,
        author_kind: 'platform_agent',
        author_agent_type: 'outreach',
        check_state: 'passed',
        body: 'It says so.',
        facts_used: uses,
      });
    }
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('mail_threads')
        .set({ state: 'answer_waiting' })
        .where('id', '=', one.thread.id)
        .execute(),
    );
    const done = await remove(fact.id);
    expect([...done.drafts_stale].sort()).toEqual([answer.draft.id, note.draft.id].sort());
    expect(await app.find('drafts', answer.draft.id)).toMatchObject({
      state: 'stale',
      stale_reason: 'A fact that it rests on was taken away',
    });
    expect((await app.find('mail_threads', one.thread.id))?.state).toBe('needs_answer');
    expect(await eventsOf(app, answer.draft.id)).toContain('draft.stale');
  });
});
