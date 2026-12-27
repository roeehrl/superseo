import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import {
  buildLead,
  buildLeadPerson,
  buildMailMessage,
  buildMailThread,
  buildSequenceEnrollment,
  buildSuppression,
} from '@superseo/testing/builders/outreach';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';
import {
  complete,
  mailbox,
  mailVenue,
  noteDraft,
  person,
  sequence,
  withOptOutHost,
} from './outreach/world.ts';

let app: TestApp;
let pad: string;
let other: string;
const org_id = codonic.id;
beforeAll(async () => {
  app = await createTestApp();
  withOptOutHost(app);
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
});
afterAll(() => app.close());

let n = 0;
const fresh = () => `reader${++n}@press-${n}.example`;
const reason = 'Asked on the phone';

describe('suppression.add', () => {
  test('puts an address on the list in its plain form, with who and why', async () => {
    const answer = await app.as.member.ok('suppression.add', {
      kind: 'address',
      value: ' Ann Berg <Ann@Studio-One.example> ',
      reason,
    });
    expect(answer).toMatchObject({
      was_there: false,
      entry: {
        kind: 'address',
        value: 'ann@studio-one.example',
        reason,
        source: 'person',
        maybe_automatic: false,
        added: { by: { name: 'Lin Wei' } },
      },
      stopped: { people: 0, messages: 0, sequences: [] },
      leads: [],
    });
    const audit = await app.audit('suppression.add');
    expect(JSON.stringify(audit.at(-1))).toContain('An address at studio-one.example');
  });

  test('stops everybody it holds for, in the sequences of every product, and cancels what had not left', async () => {
    const domain = 'every-product.example';
    const running = await sequence(app, pad);
    const later = await sequence(app, other);
    const first = await person(app, pad, running, { email: `ann@${domain}` });
    const second = await person(app, other, later, {
      email: 'Bo@Every-Product.example',
      enrollment: { state: 'held', step_sent: 1, held_reason: 'out_of_office' },
    });
    const untouched = await person(app, pad, running, { email: fresh() });
    const answer = await app.as.member.ok('suppression.add', { kind: 'domain', value: domain, reason });
    expect(answer.stopped).toMatchObject({ people: 2, messages: 3 });
    expect(answer.stopped.sequences.map(({ id }) => id).sort()).toEqual([running.id, later.id].sort());
    expect(answer.leads.map(({ id }) => id).sort()).toEqual([first.lead.id, second.lead.id].sort());
    for (const { enrollment } of [first, second]) {
      expect(await app.find('sequence_enrollments', enrollment.id)).toMatchObject({
        state: 'stopped',
        stopped_reason: 'suppressed',
        next_send_at: null,
        held_reason: null,
      });
    }
    const states = async (rows: readonly { id: string }[]) =>
      Promise.all(rows.map(async ({ id }) => (await app.find('sequence_messages', id))?.state));
    expect(await states(first.messages)).toEqual(['cancelled', 'cancelled']);
    expect(await states(second.messages)).toEqual(['sent', 'cancelled']);
    expect(await states(untouched.messages)).toEqual(['planned', 'planned']);
    expect((await app.find('sequence_enrollments', untouched.enrollment.id))?.state).toBe('scheduled');
    const told = (await app.events()).filter(({ name }) => name === 'lead.suppressed');
    expect(told.map(({ record_id }) => record_id)).toEqual(
      expect.arrayContaining([first.lead.id, second.lead.id]),
    );
    const lines = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .selectFrom('lead_events')
        .select(['kind', 'actor_kind'])
        .where('lead_id', '=', first.lead.id)
        .execute(),
    );
    expect(lines).toEqual([{ kind: 'suppressed', actor_kind: 'person' }]);
  });

  test('a domain holds for the domains under it, and not for one that only ends the same', async () => {
    const of = await sequence(app, pad);
    const under = await person(app, pad, of, { email: 'a@mail.wide-domain.example' });
    const beside = await person(app, pad, of, { email: 'a@notwide-domain.example' });
    const nobody = await buildLead(app.build, {
      org_id,
      product_id: pad,
      domain: 'www2.wide-domain.example',
    });
    const answer = await app.as.member.ok('suppression.add', {
      kind: 'domain',
      value: 'https://www.Wide-Domain.example/about',
      reason,
    });
    expect(answer.entry.value).toBe('wide-domain.example');
    expect(answer.stopped.people).toBe(1);
    expect(answer.leads.map(({ id }) => id).sort()).toEqual([under.lead.id, nobody.id].sort());
    expect((await app.find('sequence_enrollments', beside.enrollment.id))?.state).toBe('scheduled');
  });

  test('says what stopped a person: the link and a reply unsubscribe, a hard bounce bounces', async () => {
    const agent = app.platformAgent('supervisor', { productId: pad });
    for (const [source, stopped_reason, actor_kind] of [
      ['reply', 'unsubscribe', 'recipient'],
      ['opt_out_link', 'unsubscribe', 'recipient'],
      ['hard_bounce', 'bounce', 'agent'],
      ['complaint', 'suppressed', 'recipient'],
      ['address_changed', 'suppressed', 'agent'],
    ] as const) {
      const email = fresh();
      const { enrollment, lead } = await person(app, pad, await sequence(app, pad), { email });
      const { entry } = await agent.ok('suppression.add', { kind: 'address', value: email, source });
      expect(entry.source).toBe(source);
      expect((await app.find('sequence_enrollments', enrollment.id))?.stopped_reason).toBe(stopped_reason);
      const line = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.selectFrom('lead_events').select('actor_kind').where('lead_id', '=', lead.id).executeTakeFirst(),
      );
      expect(line?.actor_kind).toBe(actor_kind);
    }
  });

  test("what a member or their agent enters is a person's entry, whatever they say of it", async () => {
    for (const caller of [app.as.member, app.agent.operate]) {
      const value = fresh();
      const given = { kind: 'address', value, reason } as const;
      expect(await caller.refused('suppression.add', { ...given, source: 'reply' })).toMatchObject({
        reason: 'invalid',
        field: 'source',
      });
      expect((await caller.ok('suppression.add', { ...given, source: 'person' })).entry.source).toBe(
        'person',
      );
    }
  });

  test('the own word of the recipient takes over an entry that was there, and no admin lifts it', async () => {
    const agent = app.platformAgent('supervisor', { productId: pad });
    for (const [before, after] of [
      ['person', 'reply'],
      ['hard_bounce', 'complaint'],
      ['address_changed', 'opt_out_link'],
    ] as const) {
      const value = fresh();
      const { lead } = await person(app, pad, await sequence(app, pad), { email: value });
      const made =
        before === 'person'
          ? await app.as.member.ok('suppression.add', { kind: 'address', value, reason })
          : await agent.ok('suppression.add', { kind: 'address', value, source: before });
      app.clock.advance(60_000);
      const own = await agent.ok('suppression.add', { kind: 'address', value, source: after });
      expect(own).toMatchObject({ was_there: true, entry: { id: made.entry.id, source: after } });
      expect(await app.find('suppression', made.entry.id)).toMatchObject({
        source: after,
        added_at: app.clock.now(),
      });
      const told = (await app.events()).filter((one) => one.name === 'lead.suppressed');
      expect(told.filter(({ record_id }) => record_id === lead.id)).toHaveLength(2);
      expect(
        (await app.as.admin.refused('suppression.remove', { suppression_id: made.entry.id, reason })).reason,
      ).not.toBe('invalid');
      expect((await app.find('suppression', made.entry.id))?.lifted_at).toBeNull();
      // And the other way round nothing changes: a person's entry is weaker.
      const weaker = await app.as.member.ok('suppression.add', { kind: 'address', value, reason: 'Later' });
      expect(weaker).toMatchObject({ was_there: true, entry: { source: after } });
    }
  });

  test('who opts out again after they wrote to us is out for good again', async () => {
    const agent = app.platformAgent('supervisor', { productId: pad });
    const value = fresh();
    const { lead, person: human } = await person(app, pad, await sequence(app, pad), { email: value });
    const optOut = () => agent.ok('suppression.add', { kind: 'address', value, source: 'opt_out_link' });
    const { entry } = await optOut();
    app.clock.advance(60_000);
    const thread = await buildMailThread(app.build, {
      org_id,
      lead_id: lead.id,
      lead_person_id: human.id,
      mailbox_id: (await mailbox(app)).id,
    });
    await buildMailMessage(app.build, {
      org_id,
      thread_id: thread.id,
      direction: 'inbound',
      from_address: value,
      happened_at: app.clock.now(),
    });
    app.clock.advance(60_000);
    expect((await optOut()).entry.id).toBe(entry.id);
    expect(await app.find('suppression', entry.id)).toMatchObject({ added_at: app.clock.now() });
    await app.as.admin.refused('suppression.remove', { suppression_id: entry.id, reason });
    expect((await app.find('suppression', entry.id))?.lifted_at).toBeNull();
  });

  test('withdraws what waits when its only recipient is on the list, and leaves what others still get', async () => {
    const add = (value: string | null) =>
      app.as.member.ok('suppression.add', { kind: 'address', value: value ?? '', reason });
    const venue = (await mailVenue(app)).id;
    const note = await noteDraft(app, pad, venue);
    const asked = await app.as.member.call('outreach.note_send', { draft_version_id: note.version.id });
    if (asked.status !== 'pending_approval') throw new Error(JSON.stringify(asked));
    await add(note.person.email);
    expect((await app.find('approvals', asked.approval.id))?.state).toBe('cancelled');
    expect((await app.find('drafts', note.draft.id))?.state).toBe('ready');

    const { id, studios } = await complete(app, pad);
    const waits = await app.as.member.call('outreach.sequence_start', { sequence_id: id });
    if (waits.status !== 'pending_approval') throw new Error(JSON.stringify(waits));
    await add(studios[0]?.person.email ?? null);
    expect((await app.find('approvals', waits.approval.id))?.state).toBe('pending');
    await add(studios[1]?.person.email ?? null);
    expect((await app.find('approvals', waits.approval.id))?.state).toBe('cancelled');
    expect(await app.find('sequences', id)).toMatchObject({ state: 'draft', approval_id: null });
  });

  test('changes nothing the second time, and stops whoever was enrolled since', async () => {
    const email = fresh();
    const first = await app.as.member.ok('suppression.add', { kind: 'address', value: email, reason });
    const again = await app.as.admin.ok('suppression.add', {
      kind: 'address',
      value: email,
      reason: 'Again',
    });
    expect(again).toMatchObject({ was_there: true, entry: { id: first.entry.id, reason } });
    const since = await person(app, pad, await sequence(app, pad), { email });
    const third = await app.as.member.ok('suppression.add', { kind: 'address', value: email, reason });
    expect(third).toMatchObject({ was_there: true, stopped: { people: 1 } });
    expect((await app.find('sequence_enrollments', since.enrollment.id))?.state).toBe('stopped');
  });

  test('makes a new entry when the one before was lifted', async () => {
    const value = fresh();
    const lifted = await buildSuppression(app.build, { org_id, value, lifted_at: app.clock.now() });
    const { entry, was_there } = await app.as.member.ok('suppression.add', {
      kind: 'address',
      value,
      reason,
    });
    expect(was_there).toBe(false);
    expect(entry.id).not.toBe(lifted.id);
  });

  test('an agent of one product stops a person everywhere and reads the names of its own product alone', async () => {
    const value = 'both-products.example';
    const mine = await person(app, pad, await sequence(app, pad), { email: `ann@${value}` });
    const theirs = await person(app, other, await sequence(app, other), { email: `bo@${value}` });
    const agent = app.platformAgent('supervisor', { productId: pad });
    const answer = await agent.ok('suppression.add', { kind: 'domain', value, source: 'reply' });
    expect(answer.stopped.people).toBe(2);
    expect(answer.leads.map(({ id }) => id)).toEqual([mine.lead.id]);
    expect(answer.stopped.sequences).toHaveLength(1);
    expect((await app.find('sequence_enrollments', theirs.enrollment.id))?.state).toBe('stopped');
  });

  test('leaves the list and the sequences of another organization alone', async () => {
    const email = fresh();
    await buildSuppression(app.build, { org_id: tidewater.id, value: email });
    expect((await app.as.viewer.ok('suppression.check', { address: email })).is_suppressed).toBe(false);
    expect(
      (await app.as.member.ok('suppression.add', { kind: 'address', value: email, reason })).was_there,
    ).toBe(false);
  });

  test('refuses what is no address or domain, a person with no reason, and an agent with no source', async () => {
    const { member } = app.as;
    for (const value of ['studio.example', 'ann@studio', 'ann@@studio.example', 'a@b.example, c@d.example']) {
      expect(await member.refused('suppression.add', { kind: 'address', value, reason })).toMatchObject({
        reason: 'invalid',
        field: 'value',
      });
    }
    for (const value of ['example', 'ann@studio.example', 'two words.example']) {
      expect(await member.refused('suppression.add', { kind: 'domain', value, reason })).toMatchObject({
        reason: 'invalid',
        field: 'value',
      });
    }
    expect(await member.refused('suppression.add', { kind: 'address', value: fresh() })).toMatchObject({
      reason: 'invalid',
      field: 'reason',
    });
    expect(
      await app
        .platformAgent('supervisor', { productId: pad })
        .refused('suppression.add', { kind: 'address', value: fresh() }),
    ).toMatchObject({ reason: 'invalid', field: 'source' });
  });
});

describe('suppression.check', () => {
  test('finds the entry of an address, of its domain and of the domain over it', async () => {
    await buildSuppression(app.build, { org_id, value: 'ann@post.deep-check.example' });
    await buildSuppression(app.build, { org_id, kind: 'domain', value: 'deep-check.example' });
    await buildSuppression(app.build, {
      org_id,
      kind: 'domain',
      value: 'gone.example',
      lifted_at: app.clock.now(),
    });
    const found = await app.as.viewer.ok('suppression.check', { address: 'Ann@Post.Deep-Check.example' });
    expect(found.address).toBe('ann@post.deep-check.example');
    expect(found.is_suppressed).toBe(true);
    expect(found.entries.map(({ kind, value }) => [kind, value])).toEqual([
      ['address', 'ann@post.deep-check.example'],
      ['domain', 'deep-check.example'],
    ]);
    const domain = await app.as.viewer.ok('suppression.check', { address: 'post.deep-check.example' });
    expect(domain.entries.map(({ kind }) => kind)).toEqual(['domain']);
    for (const address of ['a@gone.example', 'a@xdeep-check.example']) {
      expect(await app.as.viewer.ok('suppression.check', { address })).toMatchObject({
        is_suppressed: false,
        entries: [],
      });
    }
    expect(await app.as.viewer.refused('suppression.check', { address: 'nothing' })).toMatchObject({
      reason: 'invalid',
      field: 'address',
    });
  });
});

describe('suppression.list', () => {
  test('lists the newest first in pages, filters, and counts the whole list', async () => {
    const own = await createTestApp();
    try {
      const product_id = (await buildProduct(own.build, { org_id, key: 'pad' })).id;
      const of = await sequence(own, product_id);
      const lead = await buildLead(own.build, { org_id, product_id });
      const human = await buildLeadPerson(own.build, { org_id, lead_id: lead.id, email: 'x@far.example' });
      await buildSequenceEnrollment(own.build, {
        org_id,
        sequence_id: of.id,
        lead_id: lead.id,
        lead_person_id: human.id,
        state: 'stopped',
        stopped_reason: 'bounce',
        step_sent: 2,
      });
      const at = (minutes: number) => new Date(own.clock.now().getTime() + minutes * 60_000);
      const entry = (value: string, minutes: number, source = 'person', kind = 'address') =>
        buildSuppression(own.build, { org_id, value, kind, source, added_at: at(minutes) });
      await entry('x@far.example', 1, 'hard_bounce');
      await entry('b@near.example', 2);
      await entry('near.example', 3, 'person', 'domain');
      await buildSuppression(own.build, { org_id, value: 'lifted@near.example', lifted_at: at(0) });

      const first = await own.as.viewer.ok('suppression.list', { limit: 2 });
      expect(first.items.map(({ value }) => value)).toEqual(['near.example', 'b@near.example']);
      const second = await own.as.viewer.ok('suppression.list', {
        limit: 2,
        cursor: first.next_cursor ?? '',
      });
      expect(second).toMatchObject({
        items: [{ value: 'x@far.example', from_sequence: { id: of.id, name: of.name, step: 2 } }],
        next_cursor: null,
        counts: {
          all: 3,
          addresses: 2,
          domains: 1,
          by_source: { person: 2, hard_bounce: 1, reply: 0 },
          written_to: 1,
        },
      });
      const values = async (input: object) =>
        (await own.as.viewer.ok('suppression.list', input)).items.map(({ value }) => value);
      expect(await values({ kind: 'domain' })).toEqual(['near.example']);
      expect(await values({ source: 'hard_bounce' })).toEqual(['x@far.example']);
      expect(await values({ search: 'NEAR' })).toEqual(['near.example', 'b@near.example']);
      expect(await values({ search: '%' })).toEqual([]);
    } finally {
      await own.close();
    }
  });
});

describe('suppression.import', () => {
  const load = (entries: object[], input: object = { reason }) =>
    app.as.member.ok('suppression.import', { entries, ...input } as never);

  test('puts every row on the list, each once, and answers those it could not read', async () => {
    const [one, two, held] = [fresh(), fresh(), fresh()];
    await buildSuppression(app.build, { org_id, value: held });
    const answer = await load([
      { value: `Ann <${one.toUpperCase()}>` },
      { value: one },
      { value: 'https://www.agency-import.example/contact', reason: 'A client' },
      { value: 'no address' },
      { kind: 'domain', value: two },
      { value: held },
    ]);
    expect(answer).toMatchObject({
      added: 2,
      were_there: 2,
      left_out: [
        { row: 4, value: 'no address' },
        { row: 5, value: two },
      ],
      stopped: { people: 0, messages: 0 },
    });
    const { items } = await app.as.viewer.ok('suppression.list', { search: 'agency-import' });
    expect(items).toMatchObject([
      { kind: 'domain', value: 'agency-import.example', reason: 'A client', source: 'person' },
    ]);
    const check = await app.as.viewer.ok('suppression.check', { address: one });
    expect(check.entries).toMatchObject([{ reason, source: 'person' }]);
    // The same list again changes nothing.
    const events = (await app.events()).length;
    expect((await load([{ value: one }])).added).toBe(0);
    expect(await app.events()).toHaveLength(events);
  });

  test('stops whoever is in a sequence, and writes no address into the audit log', async () => {
    const of = await sequence(app, pad);
    const address = fresh();
    const { enrollment, lead } = await person(app, pad, of, { email: address });
    expect((await load([{ value: address }])).stopped).toEqual({ people: 1, messages: 2 });
    expect(await app.find('sequence_enrollments', enrollment.id)).toMatchObject({
      state: 'stopped',
      stopped_reason: 'suppressed',
    });
    expect(
      (await app.events()).some((one) => one.name === 'lead.suppressed' && one.record_id === lead.id),
    ).toBe(true);
    expect(JSON.stringify((await app.audit('suppression.import')).at(-1))).not.toContain(address);
  });

  test('asks for a reason, has the source of a person, and is no work of an agent of the platform', async () => {
    const entries = [{ value: fresh() }];
    expect((await app.as.member.refused('suppression.import', { entries })).field).toBe('reason');
    await load([{ value: fresh(), reason: 'Its own' }], {});
    const agent = await app.platformAgent('supervisor', { productId: pad });
    expect((await agent.call('suppression.import', { entries, reason })).status).toBe('refused');
    const false_ = await app.as.member.refused('suppression.import', { entries, reason, source: 'reply' });
    expect(false_).toMatchObject({ reason: 'invalid', field: 'source' });
    await load(entries, { reason, source: 'person' });
    const { entries: held } = await app.as.viewer.ok('suppression.check', {
      address: entries[0]?.value ?? '',
    });
    expect(held).toMatchObject([{ source: 'person' }]);
  });
});

describe('suppression.remove', () => {
  const lift = (suppression_id: string) =>
    app.as.admin.ok('suppression.remove', { suppression_id, reason: 'It was a mistake' });
  const refused = (suppression_id: string) =>
    app.as.admin.refused('suppression.remove', { suppression_id, reason: 'It was a mistake' });

  test('lifts an entry with who and why, and starts nobody again', async () => {
    const of = await sequence(app, pad);
    const address = fresh();
    const { enrollment, lead } = await person(app, pad, of, { email: address });
    const { entry } = await app.as.member.ok('suppression.add', { kind: 'address', value: address, reason });
    const first = await app.as.admin.call('suppression.remove', {
      suppression_id: entry.id,
      reason: 'It was a mistake',
    });
    expect(first.status).toBe('needs_confirm');
    expect(await lift(entry.id)).toMatchObject({
      entry: { id: entry.id, value: address },
      leads: [{ id: lead.id, name: lead.name }],
      still_held_by: [],
    });
    expect(await app.find('suppression', entry.id)).toMatchObject({
      lifted_at: app.clock.now(),
      lifted_by: people.omar.membershipId,
      lift_reason: 'It was a mistake',
    });
    expect((await app.as.viewer.ok('suppression.check', { address })).is_suppressed).toBe(false);
    expect((await app.find('sequence_enrollments', enrollment.id))?.state).toBe('stopped');
    const events = (await app.events()).filter(({ record_id }) => record_id === lead.id);
    expect(events.map(({ name }) => name)).toContain('lead.unsuppressed');
    expect((await app.audit('suppression.remove')).at(-1)?.reason).toBe('It was a mistake');
    expect((await refused(entry.id)).reason).toBe('state');
    // It can be put on the list again, as an entry of its own.
    const again = await app.as.member.ok('suppression.add', { kind: 'address', value: address, reason });
    expect(again.entry.id).not.toBe(entry.id);
  });

  test('an entry of the recipient is lifted only after they write again from there', async () => {
    const address = fresh();
    const { lead, person: human } = await person(app, pad, await sequence(app, pad), { email: address });
    for (const source of ['opt_out_link', 'reply', 'complaint']) {
      const value = source === 'opt_out_link' ? address : fresh();
      const { id } = await buildSuppression(app.build, { org_id, value, source, added_at: app.clock.now() });
      expect(await refused(id)).toMatchObject({ reason: 'guardrail', field: 'do_not_contact' });
      if (source !== 'opt_out_link') continue;
      const from = await mailbox(app);
      const thread = await buildMailThread(app.build, {
        org_id,
        lead_id: lead.id,
        lead_person_id: human.id,
        mailbox_id: from.id,
      });
      const write = (minutes: number, direction: string) =>
        buildMailMessage(app.build, {
          org_id,
          thread_id: thread.id,
          direction,
          from_address: address,
          happened_at: new Date(app.clock.now().getTime() + minutes * 60_000),
        });
      await write(-5, 'inbound');
      await write(5, 'outbound');
      expect((await refused(id)).reason).toBe('guardrail');
      await write(6, 'inbound');
      expect((await lift(id)).leads).toMatchObject([{ id: lead.id }]);
    }
  });

  test('says what still holds, and frees no lead that something else holds', async () => {
    const domain = 'still-held.example';
    const { lead } = await person(app, pad, await sequence(app, pad), { email: `ann@${domain}` });
    const own = await buildSuppression(app.build, { org_id, value: `ann@${domain}` });
    const whole = await buildSuppression(app.build, { org_id, kind: 'domain', value: domain });
    expect(await lift(own.id)).toMatchObject({
      leads: [],
      still_held_by: [{ id: whole.id, kind: 'domain' }],
    });
    expect(await lift(whole.id)).toMatchObject({ leads: [{ id: lead.id }], still_held_by: [] });
  });

  test('is for an admin in their own session, and finds no entry of another organization', async () => {
    const { id } = await buildSuppression(app.build, { org_id, value: fresh() });
    const input = { suppression_id: id, reason: 'It was a mistake' };
    expect((await app.as.member.refused('suppression.remove', input)).reason).toBe('role');
    expect((await app.agent.administer.refused('suppression.remove', input)).reason).toBe('never');
    const theirs = await buildSuppression(app.build, { org_id: tidewater.id, value: fresh() });
    expect((await refused(theirs.id)).reason).toBe('not_found');
  });
});

conforms('main', 'suppression', () => app, {
  'suppression.list': () => ({}),
  'suppression.check': () => ({ address: 'ann@studio.example' }),
  'suppression.add': () => ({ kind: 'address', value: fresh(), reason, source: 'person' }),
  'suppression.import': () => ({ entries: [{ value: fresh() }, { value: 'press.example' }], reason }),
  'suppression.remove': async (app) => ({
    suppression_id: (await buildSuppression(app.build, { org_id, value: fresh() })).id,
    reason: 'It was the wrong address',
  }),
});
