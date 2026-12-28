/** What is read for a store, a site and mail, the demo-data check, and a whole sequence. */
import { createHash } from 'node:crypto';
import { json } from '@superseo/db';
import { fixedId } from '@superseo/testing';
import { people } from '@superseo/testing/world';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { FullResult } from '../src/index.ts';
import { createWorld, type World } from './world.fixture.ts';

const day = 86_400_000;
const optOut = 'Reply "no" and I will not write again.';
let world: World;
beforeAll(async () => {
  world = await createWorld();
});
afterAll(() => world.db.drop());
beforeEach(() => {
  world.fake.answer.up();
  world.fake.answer.embedding(null);
  world.queued.length = 0;
});

const flagsOf = (said: readonly FullResult[]) => said.flatMap(({ flags }) => flags.map(({ flag }) => flag));
const ours = () => ({ org_id: world.org_id, product_id: world.product.id });
const venue = (values: Record<string, unknown>) =>
  world.build.row('venues', {
    name: String(values.network),
    verify_state: 'verified',
    text_tier: 'draft_ok',
    ...values,
  } as never);

async function lead(name: string, kind = 'buyer') {
  const { build, org_id } = world;
  const row = await build.row('leads', {
    ...ours(),
    kind,
    name,
    source: 'person',
    domain: 'lumen.example',
  });
  const person = await build.row('lead_people', {
    org_id,
    lead_id: row.id,
    name: 'Maya Lind',
    email: `maya@${row.id}.example`,
  });
  const fact = await build.row('lead_facts', {
    org_id,
    lead_id: row.id,
    claim: 'The team reads papers together',
    source_url: 'https://lumen.example/about',
    read_at: build.at(),
    used_for: 'observation',
  });
  return { ...row, person, fact };
}

async function mailbox(cap_today: number) {
  const { build, org_id } = world;
  const connection = await build.row('connections', {
    org_id,
    provider: 'gmail',
    kind: 'mail',
    credential_kind: 'oauth',
    state: 'healthy',
    connected_at: build.at(),
  } as never);
  return build.row('mailboxes', {
    org_id,
    owner_member_id: people.dana.membershipId,
    connection_id: connection.id,
    address: `dana${build.next()}@codonic.dev`,
    domain: 'codonic.dev',
    sender_name: 'Dana Reyes',
    state: 'ramping',
    cap_today,
    cap_ceiling: 30,
  } as never);
}

describe('a community', () => {
  const text = { body: 'I make Pad. I read on trains.', facts_used: json([]) };
  test("the organization's own settings make a place stricter", async () => {
    const { build, org_id } = world;
    const place = await venue({ network: 'reddit', community: 'papers', post_route: 'by_hand' });
    const { version_id } = await world.draft({ draft: { venue_id: place.id }, version: text });
    expect(flagsOf(await world.save(version_id))).toEqual([]);
    const setting = await build.row('org_venue_overrides', {
      org_id,
      venue_id: place.id,
      text_tier: 'brief_only',
    });
    const refused = await world.save(version_id);
    expect(flagsOf(refused)).toEqual(['brief_only_prose']);
    await world.db.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('org_venue_overrides')
        .set({ text_tier: null, post_route: 'none' })
        .where('id', '=', setting.id)
        .execute(),
    );
    expect(flagsOf(await world.save(version_id))).toEqual(['route_not_allowed']);
  });

  test('a removed post stops the account everywhere until a person clears it', async () => {
    const { build } = world;
    const place = await venue({ network: 'reddit', community: 'notes', post_route: 'by_hand' });
    const other = await venue({ network: 'reddit', community: 'tablets', post_route: 'by_hand' });
    const { id: _id, venue_is_network: _own, ...same } = world.account;
    const account = await build.row('accounts', { ...same, handle: 'codonic_two' } as never);
    const { version_id } = await world.draft({
      draft: { venue_id: place.id, account_id: account.id },
      version: { ...text, body: 'I make Pad. I read in cafes.' },
    });
    expect(flagsOf(await world.save(version_id))).toEqual([]);
    await build.row('placements', {
      ...ours(),
      venue_id: other.id,
      account_id: account.id,
      route: 'by_hand',
      url: 'https://www.reddit.com/r/tablets/9',
      state: 'removed',
      posted_at: build.at(-40 * day),
      removed_at: build.at(-day),
      posted_by_kind: 'person',
      posted_by: people.dana.membershipId,
    });
    expect(flagsOf(await world.save(version_id))).toContain('stopped_after_removal');
    await world.db.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('accounts')
        .set({
          recent_activity: { days: 30, posts: 60, promotional: 2, cleared_at: build.at().toISOString() },
        })
        .where('id', '=', account.id)
        .execute(),
    );
    expect(flagsOf(await world.save(version_id))).toEqual([]);
  });
});

describe('a site', () => {
  test('reads the agreed folders, the open pull requests and what the Auditor tried', async () => {
    const { build, org_id } = world;
    const site = await venue({ network: 'own_site', post_route: 'pull_request', self_promotion: 'welcome' });
    await build.row('product_sources', { ...ours(), kind: 'site', url: 'https://codonic.dev' });
    await build.row('product_sources', {
      ...ours(),
      kind: 'repository',
      repository: 'codonic/site',
      pr_paths: ['src/pages'],
    });
    const change = (path: string) => ({
      draft: { venue_id: site.id, account_id: null, route: 'pull_request', title: 'A page on tax' },
      version: {
        body: null,
        facts_used: json([]),
        change_set: json([
          {
            path,
            before: null,
            after:
              '<html lang="en"><body><p>You enter a sum and read the tax beside it at once.</p></body></html>',
          },
        ]),
      },
    });
    const good = await world.draft(change('src/pages/tax.html'));
    expect(flagsOf(await world.save(good.version_id))).toEqual([]);
    const outside = await world.draft(change('.github/workflows/tax.html'));
    expect(flagsOf(await world.save(outside.version_id))).toContain('outside_pr_paths');
    for (const number of [1, 2, 3])
      await build.row('placements', {
        ...ours(),
        venue_id: site.id,
        route: 'pull_request',
        url: `https://github.com/codonic/site/pull/${number}`,
        state: 'recorded',
        posted_at: build.at(-day),
        posted_by_kind: 'platform',
        pr_number: number,
        pr_state: 'open',
      } as never);
    expect(org_id).toBe(world.org_id);
    expect(flagsOf(await world.save(good.version_id))).toContain('community_cap');
  });
});

describe('a store', () => {
  test('reads the limits of the store for a listing, and the review for a reply', async () => {
    const { build } = world;
    const play = await venue({
      network: 'google_play',
      name: 'Google Play',
      post_route: 'api',
      reply_route: 'api',
    });
    const listing = await world.draft({
      draft: { venue_id: play.id, account_id: null, route: 'api', text_kind: 'listing', title: '' },
      version: {
        body: null,
        facts_used: json([]),
        fields: { name: 'Pad: the reader that keeps all your notes' },
      },
    });
    expect(flagsOf(await world.save(listing.version_id))).toContain('store_field_limit');

    const reply = await world.draft({
      draft: { venue_id: play.id, account_id: null, route: 'api', text_kind: 'review_reply', title: '' },
      version: {
        body: 'Thank you. The page no longer jumps when you turn the tablet.',
        facts_used: json([]),
      },
    });
    const review = await build.row('store_reviews', {
      ...ours(),
      store: 'google_play',
      external_review_id: 'r1',
      stars: 2,
      body: 'It jumps.',
      written_at: build.at(-2 * day),
      draft_id: reply.id,
    });
    expect(flagsOf(await world.save(reply.version_id))).toEqual([]);
    await world.db.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('store_reviews')
        .set({ written_at: build.at(-9 * day) })
        .where('id', '=', review.id)
        .execute(),
    );
    expect(flagsOf(await world.save(reply.version_id))).toContain('store_field_rule');
  });
});

describe('mail', () => {
  test('a note to a person: who is written to, by which mailbox, and what was read about them', async () => {
    const { build, org_id } = world;
    const entry = await venue({
      network: 'email',
      community: 'buyer',
      name: 'Mail to a buyer',
      post_route: 'api',
      reply_route: 'api',
    });
    const box = await mailbox(5);
    const { person, fact, id } = await lead('Lumen Lab');
    const note = await world.draft({
      draft: {
        venue_id: entry.id,
        account_id: null,
        mailbox_id: box.id,
        lead_person_id: person.id,
        route: 'api',
        title: 'Your reading group',
      },
      version: {
        body: `Hi Maya,\n\nI am Dana from Codonic, and we make Pad. Your team reads papers together. Would a short look help you?\n\nDana\n\n${optOut}`,
        facts_used: json([{ claim: 'Your team reads papers together', lead_fact_id: fact.id }]),
      },
    });
    expect(flagsOf(await world.save(note.version_id))).toEqual([]);
    // The plan caps every mailbox, whatever its own ramp allows.
    const limit = await build.row('plan_limits', {
      source: 'own',
      org_id,
      key: 'emails_a_day',
      value: 0,
      reason: 'As agreed',
    } as never);
    expect(flagsOf(await world.save(note.version_id))).toEqual(['mailbox_cap']);
    await world.db.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx.deleteFrom('plan_limits').where('id', '=', limit.id).execute(),
    );
    await build.row('mail_health', {
      org_id,
      mailbox_id: box.id,
      day: '2027-01-12',
      planned: 5,
      sent: 1,
    } as never);
    for (const name of ['Omar', 'Lena'])
      await build.row('lead_people', { org_id, lead_id: id, name, last_written_at: build.at(-10 * day) });
    expect(flagsOf(await world.save(note.version_id))).toEqual(['mailbox_cap', 'lead_people_cap']);
  });

  test('a sequence is checked message by message, and its lines beside one another', async () => {
    const { build, org_id } = world;
    const box = await mailbox(20);
    const sequence = await build.row('sequences', {
      ...ours(),
      name: 'Labs',
      lead_kind: 'buyer',
      mailbox_id: box.id,
      cap_per_day: 5,
      opt_out_line: optOut,
    });
    const step = await build.row('sequence_steps', { org_id, sequence_id: sequence.id, position: 1 });
    const enrol = async (name: string, line: string, ending: string) => {
      const { id, person, fact } = await lead(name);
      const enrollment = await build.row('sequence_enrollments', {
        org_id,
        sequence_id: sequence.id,
        lead_id: id,
        lead_person_id: person.id,
        address_hash: Buffer.alloc(32, name),
      });
      return build.row('sequence_messages', {
        org_id,
        sequence_id: sequence.id,
        enrollment_id: enrollment.id,
        step_id: step.id,
        position: 1,
        subject: 'Your reading group',
        body: `Hi Maya,\n\nI am Dana from Codonic, and we make Pad. ${line} Would a look help?\n\nDana${ending}`,
        variable_line: line,
        lead_fact_id: fact.id,
      });
    };
    const good = await enrol('Lab one', 'Your team reads papers together.', `\n\n${optOut}`);
    const check = () =>
      world.as(world.personOf(people.dana), 'outreach.sequence_preview', (call) =>
        world.guardrails.checkSequence(call, { sequence_id: sequence.id }),
      );
    const first = await check();
    expect(first.messages.map(({ results }) => flagsOf(results))).toEqual([[]]);
    expect(first).toMatchObject({ refused: [], passes: true, lines: { state: 'pass' } });

    // The platform's own way out beside a link of the text is no second link.
    const link = `https://out.example/u/${'t'.repeat(32)}`;
    const both = await enrol('Lab three', 'See https://codonic.dev/pad for more.', `\n\n${optOut} ${link}`);
    const flagsOfBoth = async () => {
      const { messages } = await check();
      return flagsOf(messages.find(({ message_id }) => message_id === both.id)?.results ?? []);
    };
    expect(await flagsOfBoth()).toContain('mail_not_plain_one_link');
    await build.row('opt_out_tokens', {
      org_id,
      token_hash: createHash('sha256').update('t'.repeat(32)).digest(),
      address: 'maya@lab-three.example',
      mailbox_id: box.id,
    });
    expect(await flagsOfBoth()).not.toContain('mail_not_plain_one_link');

    const bad = await enrol('Lab two', 'Your group meets on Mondays.', '');
    const second = await check();
    expect(second.passes).toBe(false);
    const byId = new Map(second.messages.map(({ message_id, results }) => [message_id, flagsOf(results)]));
    expect(byId.get(good.id)).toEqual([]);
    expect(byId.get(bad.id)).toEqual(['mail_no_opt_out']);

    world.fake.answer.claims({ claims: [] });
    const read = await world.guardrails.readSequence(world.open, { sequence_id: sequence.id });
    const reads = read.messages.map(({ results }) => results.map(({ check }) => check));
    expect(reads.filter((checks) => checks.includes('reviewer'))).toHaveLength(2);
  });
});

describe('a sequence', () => {
  /** A sequence with one person at one lead, and the steps with their messages. */
  async function sequenceOf(
    kind: string,
    steps: { body: string; wait_days: number; step?: object; message?: object }[],
    more: { mailbox_id?: string } = {},
  ) {
    const { build, org_id } = world;
    const mailbox_id = more.mailbox_id ?? (await mailbox(20)).id;
    const sequence = await build.row('sequences', {
      ...ours(),
      name: `To a ${kind}`,
      lead_kind: kind,
      mailbox_id,
      cap_per_day: 5,
      opt_out_line: optOut,
    });
    const about = await lead(`${kind} ${build.next()}`, kind);
    const enrollment = await build.row('sequence_enrollments', {
      org_id,
      sequence_id: sequence.id,
      lead_id: about.id,
      lead_person_id: about.person.id,
      address_hash: Buffer.alloc(32, about.id),
    });
    for (const [at, { body, wait_days, step, message }] of steps.entries()) {
      const row = await build.row('sequence_steps', {
        org_id,
        sequence_id: sequence.id,
        position: at + 1,
        body,
        wait_days,
        ...step,
      } as never);
      await build.row('sequence_messages', {
        org_id,
        sequence_id: sequence.id,
        enrollment_id: enrollment.id,
        step_id: row.id,
        position: at + 1,
        subject: at === 0 ? 'Your reading group' : null,
        body: `Hi Maya,\n\nI am Dana from Codonic, and we make Pad. ${body}\n\nDana\n\n${optOut}`,
        ...message,
      } as never);
    }
    const check = () =>
      world.as(world.personOf(people.dana), 'outreach.sequence_preview', (call) =>
        world.guardrails.checkSequence(call, { sequence_id: sequence.id }),
      );
    return { sequence, about, mailbox_id, check };
  }
  const entry = (community: string, more: Record<string, unknown> = {}) =>
    venue({
      network: 'email',
      community,
      name: `Mail to a ${community}`,
      post_route: 'api',
      reply_route: 'api',
      ...more,
    });
  const tierOf = (said: { messages: readonly { results: readonly FullResult[] }[] }) =>
    said.messages.map(
      ({ results }) =>
        results.find(({ check }) => check === 'text_tier')?.flags.map(({ flag }) => flag) ?? [],
    );

  test("to a kind that wants a person's own words is refused until a person wrote them", async () => {
    await entry('creator', { text_tier: 'assisted_draft' });
    const body = 'I watched your film on margins twice and wrote down what you said about paper.';
    // Nobody recorded who wrote it.
    const unknown = await sequenceOf('creator', [{ body, wait_days: 0 }]);
    expect(tierOf(await unknown.check())).toEqual([['agent_version']]);

    const person = { author_kind: 'person', author_provider: null };
    const close = await sequenceOf('creator', [
      { body, wait_days: 0, step: { ...person, suggested_body: body.replace('twice', 'again') } },
    ]);
    const said = tierOf(await close.check());
    expect(said[0]).toContain('too_close_to_suggestion');
    expect(said[0]).not.toContain('agent_version');

    const own = await sequenceOf('creator', [
      {
        body,
        wait_days: 0,
        step: { ...person, suggested_body: 'Our product could interest your audience.' },
      },
    ]);
    expect(tierOf(await own.check())).toEqual([[]]);

    // The one line for this reader was an agent's, so the message is not all a person's.
    const line = await sequenceOf('creator', [
      {
        body,
        wait_days: 0,
        step: person,
        message: { variable_line: 'I watched your film on margins twice' },
      },
    ]);
    expect(tierOf(await line.check())).toEqual([['agent_version']]);
  });

  test("keeps the Reviewer off the provider that wrote it, and off the line's", async () => {
    await entry('partner');
    const { sequence } = await sequenceOf('partner', [
      {
        body: 'Would a short look help you?',
        wait_days: 0,
        step: { author_provider: 'anthropic' },
        message: { variable_line: 'Would a short look help you?', line_author_provider: 'openai' },
      },
    ]);
    world.fake.asked.length = 0;
    const said = await world.guardrails.readSequence(world.open, { sequence_id: sequence.id });
    expect(said.messages.flatMap(({ results }) => flagsOf(results))).toEqual([]);
    expect(world.fake.asked.find(({ task }) => task === 'reviewer.check')?.not_providers).toEqual([
      'anthropic',
      'openai',
    ]);
  });

  test('keeps to the messages and the days that the entry for the kind of lead allows', async () => {
    await entry('reviewer', {
      pacing: json({ messages_most: 2, days_between_messages: { least: 5, most: 7 } }),
    });
    const bodies = ['Would a look help?', 'I wrote last week.', 'This is my last note.'];
    const three = await sequenceOf(
      'reviewer',
      bodies.map((body, at) => ({ body, wait_days: at === 0 ? 0 : 1 })),
    );
    const said = await three.check();
    expect(said.passes).toBe(false);
    expect(said.refused).toEqual([
      '3 of 2 messages to this kind of lead.',
      expect.stringContaining('Message 2 waits 1 days, and 5 to 7'),
      expect.stringContaining('Message 3 waits 1 days'),
    ]);
    expect(said.messages.map(({ results }) => flagsOf(results).includes('message_pace'))).toEqual([
      false,
      true,
      true,
    ]);
    const two = await sequenceOf('reviewer', [
      { body: bodies[0] ?? '', wait_days: 0 },
      { body: bodies[1] ?? '', wait_days: 5 },
    ]);
    expect((await two.check()).refused).toEqual([]);
  });

  test('is refused for a person whom another mailbox wrote to, at whatever lead', async () => {
    const { build, org_id } = world;
    const { about, check, mailbox_id } = await sequenceOf('partner', [
      { body: 'Would a short look help you?', wait_days: 0 },
    ]);
    expect((await check()).refused).toEqual([]);
    // The same address stands at another lead, and that one was written to a year ago.
    const elsewhere = await lead('Elsewhere', 'partner');
    const same = await build.row('lead_people', {
      org_id,
      lead_id: elsewhere.id,
      name: 'M. Lind',
      email: about.person.email?.toUpperCase() ?? '',
    });
    const thread = (box: string) =>
      build.row('mail_threads', {
        org_id,
        mailbox_id: box,
        lead_id: elsewhere.id,
        lead_person_id: same.id,
        gmail_thread_id: `t${build.next()}`,
        created_at: build.at(-365 * day),
      } as never);
    await thread(mailbox_id);
    expect((await check()).refused).toEqual([]);
    await thread((await mailbox(20)).id);
    const said = await check();
    expect(said.refused).toEqual([expect.stringContaining('one mailbox only')]);
    expect(said.messages.flatMap(({ results }) => flagsOf(results))).toContain('other_mailbox_wrote');
  });

  test('is compared by its meaning with what the person got before', async () => {
    const { sequence, about } = await sequenceOf('partner', [
      { body: 'Would a short look help you?', wait_days: 0 },
    ]);
    const box = await mailbox(20);
    const before = await world.draft({
      draft: {
        venue_id: (await entry('curator')).id,
        account_id: null,
        mailbox_id: box.id,
        lead_person_id: about.person.id,
        route: 'api',
        state: 'sent',
        sent_at: world.build.at(-200 * day),
      },
      version: {
        body: 'Greetings from Berlin. May I show you something in ten minutes?',
        facts_used: json([]),
      },
    });
    const read = async () => {
      const said = await world.guardrails.readSequence(world.open, { sequence_id: sequence.id });
      return said.messages[0]?.results.find(({ check }) => check === 'near_duplicate');
    };
    // No vector can be made, and the result says so.
    expect(await read()).toMatchObject({
      state: 'pass',
      evidence: { word_overlap_alone: true, no_embedding: expect.any(String) },
    });
    // Every text gets the same vector here: it says the same in other words.
    world.fake.answer.embedding([1, 0, 0]);
    expect(await read()).toMatchObject({
      state: 'fail',
      flags: [{ flag: 'duplicate' }],
      evidence: { embedding_model: 'embed-a', close: [{ kind: 'message', id: before.version_id }] },
    });
  });
});

describe('the demo-data check of an asset', () => {
  const asset = (more: Record<string, unknown> = {}) =>
    world.build.row('assets', {
      ...ours(),
      kind: 'screenshot',
      file_id: null,
      video_url: 'https://video.example/a',
      made_how: 'uploaded',
      demo_statement_by: people.dana.membershipId,
      demo_statement_at: world.build.at(),
      ...more,
    } as never);
  const resultOf = async (id: string) => {
    const row = await world.db.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .selectFrom('guardrail_checks as c')
        .innerJoin('assets as a', 'a.id', 'c.asset_id')
        .where('a.id', '=', id)
        .select(['c.result', 'c.flags', 'c.evidence', 'c.retry_at', 'a.demo_check_result'])
        .executeTakeFirstOrThrow(),
    );
    return row;
  };
  const see = (texts: string[]) => world.fake.answer.words({ texts, names: [], addresses: [], domains: [] });

  test('fails on the name of a member, a lead or an entry of the never-say list', async () => {
    const { runAssetCheck } = world.framed;
    await lead('Marlow Institute');
    const shows: [string[], string][] = [
      [['Invoice for Dana Reyes'], 'Dana Reyes'],
      [['write to omar@codonic.dev'], 'omar@codonic.dev'],
      [['Marlow Institute, 12 seats'], 'Marlow Institute'],
    ];
    for (const [texts, words] of shows) {
      const { id } = await asset();
      see(texts);
      await runAssetCheck(world.open, { asset_id: id });
      const row = await resultOf(id);
      expect(row).toMatchObject({ result: 'fail', demo_check_result: 'fail' });
      expect(row.flags).toEqual(
        expect.arrayContaining([expect.objectContaining({ flag: 'demo_data', words })]),
      );
    }
  });

  test('passes demo data, keeps the words, and a draft may then use it', async () => {
    const { id } = await asset();
    const held = await world.draft({
      version: { body: 'I make Pad. This is how it looks.', facts_used: json([]), asset_ids: [id] },
    });
    expect(flagsOf(await world.save(held.version_id))).toContain('demo_data');
    see(['Pad', 'Sample paper on bees', 'Jane Example']);
    await world.framed.runAssetCheck(world.open, { asset_id: id });
    expect(await resultOf(id)).toMatchObject({
      result: 'pass',
      demo_check_result: 'pass',
      evidence: { words: expect.stringContaining('bees') },
    });
    await world.run(held.version_id);
    expect(await world.results(held.version_id)).toMatchObject({ mechanical: 'pass' });
  });

  test('writes nothing of a picture that another took the place of meanwhile', async () => {
    const { id } = await asset();
    see(['Dana Reyes']);
    let opened = 0;
    const open: typeof world.open = async (work) => {
      const result = await world.open(work);
      opened += 1;
      if (opened === 1)
        await world.db.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
          trx
            .updateTable('assets')
            .set({ video_url: 'https://video.example/b' })
            .where('id', '=', id)
            .execute(),
        );
      return result;
    };
    await world.framed.runAssetCheck(open, { asset_id: id });
    expect(await resultOf(id)).toMatchObject({ result: 'pending', demo_check_result: 'pending' });
  });

  test('that nobody could read stays unchecked and is tried again', async () => {
    const { id } = await asset();
    world.fake.answer.fail('guard.asset', 'timeout');
    await world.framed.runAssetCheck(world.open, { asset_id: id });
    expect(await resultOf(id)).toMatchObject({ result: 'not_run', demo_check_result: 'not_run' });
    expect((await resultOf(id)).retry_at).not.toBeNull();
    // What was made to be read is gone, although nobody could read it.
    expect(world.removed).toContain(fixedId('frame', id));
    const { id: video } = await asset();
    await world.guardrails.runAssetCheck(world.open, { asset_id: video });
    expect(await resultOf(video)).toMatchObject({ result: 'not_run' });
  });
});
