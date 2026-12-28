import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { buildApproval } from '@superseo/testing/builders/draft';
import { buildLead, buildLeadPerson, buildSuppression } from '@superseo/testing/builders/outreach';
import { buildCampaign } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { mailVenue, missing, person, sequence, started, studio } from '../outreach/world.ts';

let app: TestApp;
let pad: string;
let other: string;
const org_id = codonic.id;
beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
  await mailVenue(app);
});
afterAll(() => app.close());

const page = 'https://studio.example/team';

describe('lead.update', () => {
  test('changes the details, the owner and the next step, and leaves the rest', async () => {
    const lead = await buildLead(app.build, { org_id, product_id: pad, country: 'NO' });
    const whom = await buildAudience(app.build, { org_id, product_id: pad });
    const campaign = await buildCampaign(app.build, { org_id, product_id: pad, audience_id: whom.id });
    const update = (input: object) => app.as.member.ok('lead.update', { lead_id: lead.id, ...input });
    expect(
      await update({
        name: 'Studio Two',
        kind: 'editor',
        editor_type: 'newsletter_writer',
        domain: 'https://two.example/about',
        campaign_id: campaign.id,
        audience_id: whom.id,
        owner_member_id: people.lin.membershipId,
        next_step: 'Send the sample',
        next_step_due: '2027-01-20',
        reference_permission: 'logo',
      }),
    ).toMatchObject({
      name: 'Studio Two',
      kind: 'editor',
      editor_type: 'newsletter_writer',
      domain: 'two.example',
      country: 'NO',
      campaign: { id: campaign.id },
      audience: { id: whom.id },
      owner: { name: 'Lin Wei' },
      next_step: { text: 'Send the sample', due: '2027-01-20' },
    });
    expect(await app.find('leads', lead.id)).toMatchObject({
      reference_permission: 'logo',
      reference_permission_at: app.clock.now(),
    });
    expect(await update({ kind: 'buyer' }), 'a buyer is no kind of editor').toMatchObject({
      editor_type: null,
    });
    expect(await update({ next_step: null, owner_member_id: null, country: '' })).toMatchObject({
      next_step: null,
      owner: null,
      country: null,
    });
    const events = (await app.events()).length;
    await update({ name: 'Studio Two', next_step: null });
    expect(await app.events()).toHaveLength(events);
  });

  test('refuses what does not fit', async () => {
    const lead = await buildLead(app.build, { org_id, product_id: pad });
    const refused = (input: object, id = lead.id) =>
      app.as.member.refused('lead.update', { lead_id: id, ...input });
    expect(await refused({})).toMatchObject({ field: 'lead_id' });
    expect((await refused({ name: 'x' }, missing)).reason).toBe('not_found');
    expect(await refused({ editor_type: 'blogger' })).toMatchObject({ field: 'editor_type' });
    expect(await refused({ next_step_due: '2027-02-01' })).toMatchObject({ field: 'next_step_due' });
    const twin = await buildLead(app.build, { org_id, product_id: pad });
    expect(await refused({ domain: twin.domain })).toMatchObject({ field: 'domain' });
    await buildSuppression(app.build, { org_id, kind: 'domain', value: 'stopped.example' });
    expect(await refused({ domain: 'stopped.example' })).toMatchObject({ field: 'do_not_contact' });
    const whom = await buildAudience(app.build, { org_id, product_id: other });
    const campaign = await buildCampaign(app.build, { org_id, product_id: other, audience_id: whom.id });
    expect(await refused({ campaign_id: campaign.id })).toMatchObject({ field: 'campaign_id' });
    expect(await refused({ audience_id: whom.id })).toMatchObject({ field: 'audience_id' });
    expect((await refused({ owner_member_id: missing })).reason).toBe('not_found');
    const { lead: written } = await person(app, pad, await sequence(app, pad));
    expect(await refused({ kind: 'partner' }, written.id)).toMatchObject({
      reason: 'state',
      next: { operation: 'outreach.sequence_remove' },
    });
    const agent = await app.platformAgent('supervisor', { productId: other });
    expect((await agent.refused('lead.update', { lead_id: lead.id, name: 'x' })).reason).toBe('scope');
  });
});

describe('lead.refresh', () => {
  test('sends one run to read the facts of the lead again', async () => {
    const whom = await buildAudience(app.build, { org_id, product_id: pad, state: 'confirmed' });
    const { lead } = await studio(app, pad, { audience_id: whom.id });
    const first = await app.as.member.ok('lead.refresh', { lead_id: lead.id });
    expect(first).toMatchObject({ lead_id: lead.id, facts: 1, was_running: false });
    expect(await app.find('runs', first.run_id)).toMatchObject({ agent_type: 'outreach', product_id: pad });
    const content = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('run_content').select('content').where('run_id', '=', first.run_id).execute(),
    );
    expect(JSON.stringify(content)).toContain(lead.id);
    expect(await app.as.member.ok('lead.refresh', { lead_id: lead.id })).toMatchObject({
      run_id: first.run_id,
      was_running: true,
    });
    expect((await app.as.viewer.ok('lead.get', { lead_id: lead.id })).refresh_run_id).toBe(first.run_id);
  });

  test('refuses a closed lead, one on the do-not-contact list, and a product without an audience', async () => {
    const refused = (lead_id: string) => app.as.member.refused('lead.refresh', { lead_id });
    const closed = await buildLead(app.build, { org_id, product_id: pad, stage: 'closed' });
    expect(await refused(closed.id)).toMatchObject({ reason: 'state', next: { operation: 'lead.reopen' } });
    const whom = await buildAudience(app.build, { org_id, product_id: pad, state: 'confirmed' });
    const listed = await buildLead(app.build, { org_id, product_id: pad, audience_id: whom.id });
    await buildSuppression(app.build, { org_id, kind: 'domain', value: String(listed.domain) });
    expect(await refused(listed.id)).toMatchObject({ reason: 'guardrail', field: 'do_not_contact' });
    const nobody = await buildLead(app.build, { org_id, product_id: other });
    expect(await refused(nobody.id)).toMatchObject({ next: { operation: 'audience.confirm' } });
  });
});

describe('the people of a lead', () => {
  test('lead.person_add keeps where the address was published, and the first person comes first', async () => {
    const lead = await buildLead(app.build, { org_id, product_id: pad });
    const add = (input: object) =>
      app.as.member.ok('lead.person_add', { lead_id: lead.id, name: 'Mia Berg', ...input });
    expect(
      await add({ email: 'Mia@Studio.example', email_source_url: page, timezone: 'Europe/Oslo' }),
    ).toMatchObject({
      email: 'mia@studio.example',
      email_source_url: page,
      email_read_at: app.clock.now().toISOString(),
      email_check: 'ok',
      is_primary: true,
      known_contact: null,
    });
    const known = await add({ name: 'Bo Lie', email: 'bo@studio.example', known_contact: true });
    expect(known).toMatchObject({ is_primary: false, known_contact: { by: { name: 'Lin Wei' } } });
    expect(await add({ name: 'Eva', is_primary: true })).toMatchObject({ is_primary: true, email: null });
    const { people: now } = await app.as.viewer.ok('lead.get', { lead_id: lead.id });
    expect(now.filter(({ is_primary }) => is_primary).map(({ name }) => name)).toEqual(['Eva']);
    const audit = JSON.stringify((await app.audit('lead.person_add')).at(-1));
    expect(audit, 'the name of a person stays behind the wall').not.toContain('Eva');
  });

  test.each([
    ['nothing says where it is from', { email: 'a@b.example' }, 'email_source_url'],
    ['GitHub', { email: 'a@b.example', email_source_url: 'https://github.com/a' }, 'address_source'],
    [
      'a commit on another host',
      { email: 'a@b.example', email_source_url: 'https://code.example/a/b/-/commit/1f' },
      'address_source',
    ],
    ['an address of nobody', { email: '1+a@users.noreply.github.com', known_contact: true }, 'email'],
    ['no address', { email: 'mia at studio', known_contact: true }, 'email'],
    ['a page without the address', { email_source_url: page }, 'email'],
    ['a zone that is none', { timezone: 'Mars/Base' }, 'timezone'],
  ])('refuses %s', async (_what, input, field) => {
    const lead = await buildLead(app.build, { org_id, product_id: pad });
    expect(
      await app.as.member.refused('lead.person_add', { lead_id: lead.id, name: 'Mia', ...input }),
    ).toMatchObject({ field });
  });

  test('refuses who is on the list, who is there already, and an agent that claims to know somebody', async () => {
    const { lead, person: human } = await studio(app, pad);
    await buildSuppression(app.build, { org_id, value: 'stop@studio.example' });
    const refused = (input: object) =>
      app.as.member.refused('lead.person_add', { lead_id: lead.id, name: 'Mia', ...input });
    expect(await refused({ email: 'stop@studio.example', known_contact: true })).toMatchObject({
      reason: 'guardrail',
      field: 'do_not_contact',
    });
    expect(await refused({ email: human.email, email_source_url: page })).toMatchObject({ field: 'email' });
    expect(await refused({ name: human.name })).toMatchObject({ field: 'name' });
    const agent = await app.platformAgent('supervisor', { productId: pad });
    expect(
      await agent.refused('lead.add', {
        product_id: pad,
        name: 'Ola',
        source_url: page,
        people: [{ name: 'Ola', email: 'ola@studio.example', known_contact: true }],
      }),
    ).toMatchObject({ field: 'people.0.known_contact' });
  });

  test('lead.person_update: a new address needs its own page and is not checked yet', async () => {
    const lead = await buildLead(app.build, { org_id, product_id: pad });
    const values = { org_id, lead_id: lead.id };
    const first = await buildLeadPerson(app.build, { ...values, is_primary: true, email_check: 'ok' });
    const second = await buildLeadPerson(app.build, values);
    const update = (input: object) =>
      app.as.member.ok('lead.person_update', { person_id: first.id, ...input });
    const refused = (input: object) =>
      app.as.member.refused('lead.person_update', { person_id: first.id, ...input });
    expect(await refused({ email: 'new@studio.example' })).toMatchObject({ field: 'email_source_url' });
    expect(await refused({ email_source_url: null })).toMatchObject({ field: 'email_source_url' });
    expect(await refused({ email: second.email, email_source_url: page })).toMatchObject({ field: 'email' });
    expect(await refused({ is_primary: false })).toMatchObject({ field: 'is_primary' });
    expect(await refused({})).toMatchObject({ field: 'person_id' });
    expect(await refused({ email: null, email_source_url: page })).toMatchObject({ field: 'email' });
    expect(await refused({ email_source_url: 'https://github.com/x/y' })).toMatchObject({
      field: 'address_source',
    });
    expect(
      await update({ email: 'new@studio.example', email_source_url: page, role: 'Owner' }),
    ).toMatchObject({
      email: 'new@studio.example',
      email_check: 'ok',
      email_source_url: page,
      role: 'Owner',
    });
    expect(await update({ known_contact: true })).toMatchObject({
      known_contact: { by: { name: 'Lin Wei' } },
    });
    expect(await update({ email_source_url: null })).toMatchObject({ email_source_url: null });
    expect(await refused({ known_contact: false })).toMatchObject({ field: 'email_source_url' });
    expect(await update({ email: null })).toMatchObject({ email: null });
    expect(await update({ known_contact: false })).toMatchObject({ known_contact: null });
    const events = (await app.events()).length;
    await update({ role: 'Owner' });
    expect(await app.events()).toHaveLength(events);
    await app.as.member.ok('lead.person_update', { person_id: second.id, is_primary: true });
    expect(await app.find('lead_people', first.id)).toMatchObject({ is_primary: false });
    expect(
      (await app.as.member.refused('lead.person_update', { person_id: missing, role: 'x' })).reason,
    ).toBe('not_found');
  });

  test('flags shared role addresses as risky and checks MX when a lookup hook is provided', async () => {
    const { preListEmailCheck } = await import('../../../../src/domain/leads/people.ts');
    const lead = await buildLead(app.build, { org_id, product_id: pad });
    for (const prefix of ['info', 'hello', 'contact', 'sales', 'support', 'admin', 'team', 'office']) {
      const added = await app.as.member.ok('lead.person_add', {
        lead_id: lead.id,
        name: `Role ${prefix}`,
        email: `${prefix}@studio.example`,
        email_source_url: page,
      });
      expect(added).toMatchObject({ email_check: 'risky' });
    }
    expect(await preListEmailCheck('mia@studio.example', { checkMx: async () => false })).toBe('bad');
    expect(await preListEmailCheck('mia@studio.example', { checkMx: async () => true })).toBe('ok');
    expect(await preListEmailCheck('info@studio.example', { namedPerson: false })).toBe('ok');
  });

  test('wires injectable MX verification through lead.person_add, lead.person_update, and lead.qualify', async () => {
    const { createMxResolver, setMxResolverForTests } = await import(
      '../../../../src/domain/leads/people.ts'
    );
    const resolverCalls: string[] = [];
    const resolver = createMxResolver({
      resolveMx: async (domain) => {
        resolverCalls.push(domain);
        if (domain === 'has-mx.example') return [{ exchange: 'mail.has-mx.example', priority: 10 }];
        if (domain === 'null-mx.example') return [{ exchange: '.', priority: 0 }];
        if (domain === 'no-mx.example') {
          const error = new Error('not found') as NodeJS.ErrnoException;
          error.code = 'ENOTFOUND';
          throw error;
        }
        const error = new Error('servfail') as NodeJS.ErrnoException;
        error.code = 'ESERVFAIL';
        throw error;
      },
    });
    expect(await resolver('has-mx.example')).toBe(true);
    expect(await resolver('has-mx.example')).toBe(true);
    expect(resolverCalls.filter((domain) => domain === 'has-mx.example')).toHaveLength(1);
    expect(await resolver('null-mx.example')).toBe(false);
    expect(await resolver('no-mx.example')).toBe(false);
    expect(await resolver('flaky.example')).toBeUndefined();
    expect(await resolver('flaky.example')).toBeUndefined();
    expect(resolverCalls.filter((domain) => domain === 'flaky.example')).toHaveLength(2);

    setMxResolverForTests(resolver);
    try {
      const lead = await buildLead(app.build, { org_id, product_id: pad });
      const goodPerson = await app.as.member.ok('lead.person_add', {
        lead_id: lead.id,
        name: 'Good MX',
        email: 'good@has-mx.example',
        email_source_url: page,
      });
      expect(goodPerson).toMatchObject({ email_check: 'ok' });

      const badPerson = await app.as.member.ok('lead.person_add', {
        lead_id: lead.id,
        name: 'No MX',
        email: 'gone@no-mx.example',
        email_source_url: page,
      });
      expect(badPerson).toMatchObject({ email_check: 'bad' });

      const flakyPerson = await app.as.member.ok('lead.person_add', {
        lead_id: lead.id,
        name: 'Flaky MX',
        email: 'temp@flaky.example',
        email_source_url: page,
      });
      expect(flakyPerson).toMatchObject({ email_check: 'risky' });

      expect(
        await app.as.member.ok('lead.person_update', {
          person_id: goodPerson.id,
          email: 'updated@no-mx.example',
          email_source_url: page,
        }),
      ).toMatchObject({ email_check: 'bad' });
      expect(
        await app.as.member.ok('lead.person_update', {
          person_id: badPerson.id,
          email: 'recovered@has-mx.example',
          email_source_url: page,
        }),
      ).toMatchObject({ email_check: 'ok' });

      const audience = await buildAudience(app.build, {
        org_id,
        product_id: pad,
        state: 'confirmed',
        traits: ['Builds sites'],
      });
      const qualifyLead = await buildLead(app.build, { org_id, product_id: pad, audience_id: audience.id });
      const qualified = await app.as.member.ok('lead.qualify', {
        lead_id: qualifyLead.id,
        facts: [
          {
            claim: 'Builds sites',
            evidence: { quote: 'We build sites.', from: 'page', source: page },
            used_for: 'trait',
            criterion: 'Builds sites',
            result: 'met',
          },
        ],
        contact: {
          route: 'email',
          address: 'dead@no-mx.example',
          source_url: page,
          shown_as: 'contact_page',
          name: 'Dead Contact',
          role: 'Owner',
        },
      });
      expect(qualified.qualified).toBe(false);
      expect(qualified.lacks).toEqual([{ what: 'address', criterion: null }]);
      const [contactRow] = (await app.as.viewer.ok('lead.get', { lead_id: qualifyLead.id })).people;
      expect(contactRow).toMatchObject({ email: 'dead@no-mx.example', email_check: 'bad' });
    } finally {
      setMxResolverForTests(undefined);
    }
  });

  test('runs MX resolution outside PostgreSQL FOR UPDATE locks and skips lookup when email is unchanged or omitted', async () => {
    const { createMxResolver, setMxResolverForTests } = await import(
      '../../../../src/domain/leads/people.ts'
    );
    const { sql } = await import('kysely');
    const lead = await buildLead(app.build, { org_id, product_id: pad });
    const existing = await buildLeadPerson(app.build, {
      org_id,
      lead_id: lead.id,
      email: 'kept@same.example',
      email_source_url: page,
    });
    const looked: string[] = [];
    const lockCheckLeadId: string | null = lead.id;
    let lockCheckPersonId: string | null = null;
    const assertUnlocked = async () => {
      await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
        if (lockCheckLeadId !== null) {
          await sql`select id from leads where id = ${lockCheckLeadId} for update nowait`.execute(trx);
        }
        if (lockCheckPersonId !== null) {
          await sql`select id from lead_people where id = ${lockCheckPersonId} for update nowait`.execute(
            trx,
          );
        }
      });
    };
    setMxResolverForTests(
      createMxResolver({
        resolveMx: async (domain) => {
          looked.push(domain);
          await assertUnlocked();
          return [{ exchange: `mail.${domain}`, priority: 10 }];
        },
      }),
    );
    try {
      const added = await app.as.member.ok('lead.person_add', {
        lead_id: lead.id,
        name: 'Unlocked Add',
        email: 'unlocked@add-mx.example',
        email_source_url: page,
      });
      expect(added).toMatchObject({ email_check: 'ok' });

      lockCheckPersonId = existing.id;
      await app.as.member.ok('lead.person_update', { person_id: existing.id, role: 'CTO' });
      await app.as.member.ok('lead.person_update', {
        person_id: existing.id,
        email: 'kept@same.example',
        email_source_url: page,
      });
      expect(looked).toEqual(['add-mx.example']);

      const updated = await app.as.member.ok('lead.person_update', {
        person_id: existing.id,
        email: 'fresh@update-mx.example',
        email_source_url: page,
      });
      expect(updated).toMatchObject({ email_check: 'ok' });

      lockCheckPersonId = null;
      await app.as.member.ok('lead.qualify', {
        lead_id: lead.id,
        facts: [
          {
            claim: 'Has site',
            evidence: { quote: 'We have a site.', from: 'page', source: page },
            used_for: 'signal',
          },
        ],
        contact: {
          route: 'email',
          address: 'contact@qualify-mx.example',
          source_url: page,
          shown_as: 'contact_page',
          name: 'Qualify Contact',
          role: 'Owner',
        },
      });
      expect(looked).toEqual(['add-mx.example', 'update-mx.example', 'qualify-mx.example']);
    } finally {
      setMxResolverForTests(undefined);
    }
  });

  test('the address of somebody in a released sequence stays the one that a person said yes to', async () => {
    const { studios } = await started(app, pad, { people: 1 });
    const human = studios[0]?.person.id ?? '';
    const change = { person_id: human, email: 'else@studio.example', email_source_url: page };
    expect(await app.as.member.refused('lead.person_update', change)).toMatchObject({
      reason: 'state',
      next: { operation: 'outreach.sequence_remove' },
    });
    const draft = await person(app, pad, await sequence(app, pad));
    const id = draft.person.id;
    expect((await app.as.member.refused('lead.person_update', { person_id: id, email: null })).reason).toBe(
      'state',
    );
    await app.as.member.ok('lead.person_update', { ...change, person_id: id });
  });

  test('lead.person_remove takes them out of the lead and of the sequence, and the next one comes first', async () => {
    const { studios, id: sequence_id } = await started(app, pad, { people: 1 });
    const { lead, person: human, enrollment_id } = studios[0] as (typeof studios)[number];
    const next = await buildLeadPerson(app.build, { org_id, lead_id: lead.id });
    expect(
      await app.as.member.ok('lead.person_remove', { person_id: human.id, reason: 'Left the studio' }),
    ).toEqual({
      person_id: human.id,
      lead_id: lead.id,
      sequence_id,
      messages_cancelled: 2,
      notes_withdrawn: 0,
      primary_person_id: next.id,
    });
    expect(await app.find('sequence_enrollments', enrollment_id)).toMatchObject({
      state: 'stopped',
      stopped_reason: 'removed',
    });
    expect(await app.find('lead_people', human.id)).toMatchObject({
      removed_at: app.clock.now(),
      removed_by: people.lin.membershipId,
      is_primary: false,
    });
    expect((await app.as.member.refused('lead.person_remove', { person_id: human.id })).reason).toBe(
      'not_found',
    );
    expect(await app.as.member.ok('lead.person_remove', { person_id: next.id })).toMatchObject({
      sequence_id: null,
      messages_cancelled: 0,
      primary_person_id: null,
    });
  });

  /** A request to send one note to somebody, in the state that is given. */
  const noteTo = (record_id: string, values: object = {}) =>
    buildApproval(app.build, {
      org_id,
      product_id: pad,
      operation: 'outreach.note_send',
      record_kind: 'lead_person',
      record_id,
      ...values,
    });
  const yes = {
    state: 'approved',
    decided_at: new Date('2027-01-12T08:00:00Z'),
    decided_channel: 'app',
    decided_by: people.dana.membershipId,
    decided_session_id: missing,
    use_by: new Date('2027-02-12T08:00:00Z'),
  } as const;

  test('lead.person_remove withdraws a note that waits for its yes, or has it and has not left', async () => {
    const { lead, person: human } = await studio(app, pad);
    const next = await buildLeadPerson(app.build, { org_id, lead_id: lead.id });
    const requests = [await noteTo(human.id), await noteTo(human.id, yes)];
    const kept = await noteTo(next.id);
    expect(await app.as.member.ok('lead.person_remove', { person_id: human.id })).toMatchObject({
      notes_withdrawn: 2,
    });
    for (const { id } of requests) {
      expect(await app.find('approvals', id)).toMatchObject({
        state: 'cancelled',
        cancel_reason: 'The person was taken out of the lead',
      });
    }
    expect((await app.find('approvals', kept.id))?.state).toBe('pending');
  });

  test('lead.person_remove waits while a note to them leaves', async () => {
    const { person: human } = await studio(app, pad);
    await noteTo(human.id, { ...yes, sending_since: app.clock.now() });
    expect(await app.as.member.refused('lead.person_remove', { person_id: human.id })).toMatchObject({
      reason: 'state',
    });
    expect((await app.find('lead_people', human.id))?.removed_at).toBeNull();
  });
});

test('nobody changes a lead of the other organization', async () => {
  const { person: human } = await studio(app, pad);
  expect((await app.other.refused('lead.person_update', { person_id: human.id, role: 'x' })).reason).toBe(
    'not_found',
  );
});
