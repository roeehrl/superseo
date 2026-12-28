/** What is inside a standing approval of each kind, field by field, and what never is. Chapter 28 sections 2.2 and 2.3. */
import type { ReleaseItem } from '@superseo/api-contract/ports';
import { json } from '@superseo/db';
import { buildPlacement } from '@superseo/testing/builders/draft';
import { buildVenue } from '@superseo/testing/builders/venue';
import { people } from '@superseo/testing/world';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  beginSending,
  finishReading,
  markSent,
  mayLeave,
  messageMayLeave,
  pauseAutopost,
  spend,
} from '../index.ts';
import { createReleaseWorld, type DraftOptions, type ReleaseWorld } from './world.ts';

const day = 86_400_000;
let world: ReleaseWorld;
beforeEach(async () => {
  world = await createReleaseWorld();
});
afterEach(() => world.app.close());

/** Why an item waits. `second_reader`: everything else holds, so it is inside. */
async function waits(
  item: ReleaseItem,
  operation = 'approval.request',
  by = world.supervisor,
): Promise<string | null> {
  const answer = (await by.call(operation, item, { confirm: true })) as unknown as {
    approval?: { id: string };
  };
  if (answer.approval === undefined) throw new Error(JSON.stringify(answer));
  return (await world.row(answer.approval.id)).waits_because;
}
const inside = 'second_reader';
const outside = 'no_standing';
const examples = async (options: DraftOptions) =>
  Promise.all([1, 2, 3].map(async () => (await world.draft(options)).id));

async function mailWorld() {
  const { build, org_id, product } = world;
  const connection = await build.row('connections', {
    org_id,
    provider: 'gmail',
    kind: 'mail',
    credential_kind: 'oauth',
    state: 'healthy',
    connected_at: build.at(),
  });
  const mailbox = await build.row('mailboxes', {
    org_id,
    connection_id: connection.id,
    owner_member_id: people.dana.membershipId,
    address: 'dana@mail.codonic.dev',
    domain: 'mail.codonic.dev',
    state: 'sending',
    cap_today: 20,
  });
  const audience = await build.row('audiences', {
    org_id,
    product_id: product.id,
    name: 'Tool makers',
    traits: ['makes tools'],
    roles: ['Founder'],
    state: 'confirmed',
    confirmed_at: build.at(),
  });
  const campaign = await build.row('campaigns', {
    org_id,
    product_id: product.id,
    audience_id: audience.id,
    name: 'Spring',
    state: 'active',
  });
  const personWith = async (person: object = {}, lead: object = {}) => {
    const n = build.next();
    const held = await build.row('leads', {
      org_id,
      product_id: product.id,
      campaign_id: campaign.id,
      audience_id: audience.id,
      kind: 'buyer',
      name: `Company ${n}`,
      source: 'run',
      stage: 'qualified',
      ...lead,
    });
    return build.row('lead_people', {
      org_id,
      lead_id: held.id,
      name: `Person ${n}`,
      role: 'founder',
      email: `person${n}@company-${n}.example`,
      email_check: 'ok',
      ...person,
    });
  };
  return { mailbox, audience, campaign, personWith };
}

describe('email_first (case 34)', () => {
  async function sequences() {
    const mail = await mailWorld();
    const { build, org_id, product } = world;
    const mailPlace = await world.placeWith();
    const standing = await world.standing(
      {
        kind: 'email_first',
        venue_id: mailPlace.id,
        account_id: null,
        mailbox_id: mail.mailbox.id,
        caps: { per_day: 2 },
        scope: {
          campaign: mail.campaign.id,
          lead_kind: 'buyer',
          audience_rule: {
            audience_id: mail.audience.id,
            traits: ['makes tools'],
            roles: ['Founder'],
            disqualifiers: [],
          },
        },
      },
      await examples({ venue_id: mailPlace.id, text_kind: 'first_email' }),
    );
    const sequenceOf = async (
      persons: { id: string; lead_id: string; email: string | null }[],
      set: object = {},
    ) => {
      const sequence = await build.row('sequences', {
        org_id,
        name: `Sequence ${build.next()}`,
        product_id: product.id,
        campaign_id: mail.campaign.id,
        mailbox_id: mail.mailbox.id,
        lead_kind: 'buyer',
        cap_per_day: 2,
        not_after: build.at(20 * day),
        ...set,
      });
      for (const person of persons) {
        await build.row('sequence_enrollments', {
          org_id,
          sequence_id: sequence.id,
          lead_id: person.lead_id,
          lead_person_id: person.id,
          address_hash: Buffer.alloc(32, build.next()),
        });
      }
      const version = await world.draft({ venue_id: mailPlace.id, text_kind: 'first_email' });
      const messages = persons.map(({ email }) => ({ to: email, step: 1, text: version.text }));
      const item: ReleaseItem = {
        payload: {
          messages,
          people: persons.map(({ id }) => id),
          cap_per_day: 2,
          not_after: build.at(20 * day).toISOString(),
        },
        product_id: product.id,
        campaign_id: mail.campaign.id,
        draft_version_id: version.id,
        record: { kind: 'sequence', id: sequence.id },
        sends_total: persons.length,
        standing_kind: 'email_first',
        text_kind: 'first_email',
        venue_id: mailPlace.id,
        mailbox_id: mail.mailbox.id,
        route: 'api',
      };
      return { item, sequence, version, messages };
    };
    return { ...mail, mailPlace, standing, sequenceOf };
  }

  it('counts a text of it that was given up, though it never came to the step', async () => {
    const { standing, personWith, sequenceOf, mailbox, campaign, mailPlace } = await sequences();
    const { sequence, version } = await sequenceOf([await personWith()], { not_after: null });
    await world.change('sequences', { text_draft_id: version.draft_id }, sequence.id);
    await world.flag(version, { mailbox_id: mailbox.id, campaign_id: campaign.id });
    expect((await world.standingRow(standing.id)).miss_streak).toBe(1);
    // A note to one person is held against the same scope.
    const note = await world.draft({
      venue_id: mailPlace.id,
      text_kind: 'note',
      lead_person_id: (await personWith()).id,
    });
    await world.flag(note, { mailbox_id: mailbox.id, campaign_id: campaign.id });
    expect((await world.standingRow(standing.id)).miss_streak).toBe(2);
    const other = await world.draft({
      venue_id: mailPlace.id,
      text_kind: 'note',
      lead_person_id: (await personWith({ role: 'Intern' })).id,
    });
    await world.flag(other, { mailbox_id: mailbox.id, campaign_id: campaign.id });
    expect((await world.standingRow(standing.id)).miss_streak).toBe(2);
  });

  it('covers a sequence when every person in it matches the rule', async () => {
    const { standing, personWith, sequenceOf } = await sequences();
    const good = await sequenceOf([await personWith(), await personWith(), await personWith()]);
    expect(await waits(good.item, 'outreach.sequence_start')).toBe(inside);
    const { released } = await world.asWorker((desk) =>
      finishReading(
        desk,
        { draft_version_id: good.version.id, standing_approval_id: standing.id },
        { said: 'agreed' },
      ),
    );
    const [id = ''] = released;
    expect(await world.row(id)).toMatchObject({ kind: 'standing', sends_total: 3 });

    const send = (message: object, to = String(good.messages[0]?.to)) =>
      world.asWorker((desk) => messageMayLeave(desk, { approval_id: id, message: message as never, to }));
    expect((await send(good.messages[0] ?? {})).outcome).toBe('go');
    // The recipient opts out after the release: that send is skipped, and the rest goes on.
    await world.build.row('suppression', {
      org_id: world.org_id,
      kind: 'address',
      value: String(good.messages[0]?.to),
      source: 'opt_out_link',
    });
    expect((await send(good.messages[0] ?? {})).outcome).toBe('skip');
    expect((await send(good.messages[1] ?? {}, String(good.messages[1]?.to))).outcome).toBe('go');
    // The mailbox pauses itself after the yes: the sends wait.
    await world.change('mailboxes', { state: 'paused_itself' }, good.item.mailbox_id ?? '');
    expect((await send(good.messages[1] ?? {}, String(good.messages[1]?.to))).outcome).toBe('held');
    // A message that the payload does not list voids the approval and refuses the send.
    await world.change('mailboxes', { state: 'sending' }, good.item.mailbox_id ?? '');
    expect((await send({ ...good.messages[0], text: 'Another' })).outcome).toBe('never');
    expect(await world.row(id)).toMatchObject({ state: 'void' });
  });

  it('waits with one person outside the rule, whatever is different', async () => {
    const { personWith, sequenceOf, standing, audience } = await sequences();
    const others = [
      await personWith({ role: 'Engineer' }),
      await personWith({ role: null }),
      await personWith({ last_written_at: world.build.at(-10 * day) }),
      await personWith({}, { kind: 'partner' }),
      await personWith({}, { stage: 'found' }),
      await personWith({}, { audience_id: null }),
      await personWith({}, { campaign_id: null }),
    ];
    for (const other of others) {
      const { item } = await sequenceOf([await personWith(), other]);
      expect(await waits(item, 'outreach.sequence_start'), JSON.stringify(other)).toBe(outside);
    }
    const late = await sequenceOf([await personWith()]);
    const payload = { ...late.item.payload, not_after: world.build.at(40 * day).toISOString() };
    expect(await waits({ ...late.item, payload }, 'outreach.sequence_start')).toBe(outside);
    expect((await world.standingRow(standing.id)).state).toBe('active');
    // The audience changed since the person read the rule.
    await world.app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      await trx
        .updateTable('audiences')
        .set({ roles: ['Founder', 'Buyer'] })
        .where('id', '=', audience.id)
        .execute();
    });
    const after = await sequenceOf([await personWith()]);
    expect(await waits(after.item, 'outreach.sequence_start')).toBe(outside);
  });

  it('still waits where the breakpoint for a new person is on, and is refused for somebody who opted out', async () => {
    const { personWith, sequenceOf } = await sequences();
    const person = await personWith();
    await world.change('org_settings', {
      breakpoints: json({ new_person: { set_by: null, set_at: '2027-01-12T09:00:00.000Z' } }),
    });
    const { item } = await sequenceOf([person]);
    expect(await waits(item, 'outreach.sequence_start')).toBe('breakpoint');
    const gone = await personWith();
    await world.build.row('suppression', {
      org_id: world.org_id,
      kind: 'domain',
      value: String(gone.email).split('@')[1] ?? '',
      source: 'person',
    });
    const refusal = await world.member.refused('outreach.sequence_start', (await sequenceOf([gone])).item);
    expect(refusal).toMatchObject({ reason: 'guardrail', field: 'do_not_contact' });
  });

  it('waits for text and people that a coding agent put together', async () => {
    const { personWith, sequenceOf } = await sequences();
    const { item } = await sequenceOf([await personWith()], { created_via_login_id: world.account.id });
    expect(await waits(item, 'outreach.sequence_start')).toBe('agent_text');
  });

  it('waits for text and people that a script token put together', async () => {
    const { personWith, sequenceOf } = await sequences();
    const { item } = await sequenceOf([await personWith()], {
      created_via_login_id: null,
      created_by_agent: true,
    });
    expect(await waits(item, 'outreach.sequence_start')).toBe('agent_text');
  });

  it('refuses standing release while its connection is lost without emitting standing.released', async () => {
    const { personWith, sequenceOf, mailbox } = await sequences();
    const { item } = await sequenceOf([await personWith()]);
    const connRow = await world.app.find('mailboxes', mailbox.id);
    await world.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('connections')
        .set({ state: 'lost' })
        .where('id', '=', connRow?.connection_id ?? '')
        .execute(),
    );
    const eventsBefore = (await world.app.events()).filter(({ name }) => name === 'standing.released').length;
    expect(await world.supervisor.refused('outreach.sequence_start', item)).toMatchObject({
      reason: 'state',
      next: { operation: 'connection.reconnect' },
    });
    const eventsAfter = (await world.app.events()).filter(({ name }) => name === 'standing.released').length;
    expect(eventsAfter).toBe(eventsBefore);
  });
});

describe('the own channel on Bluesky, where the place itself is Assisted draft (13 section 5.3)', () => {
  it('lets out what is on its own feed and under its own posts, and nothing in the thread of others', async () => {
    const { build, org_id, product } = world;
    const whole = await buildVenue(build, { network: 'bluesky' });
    const feed = await world.placeWith({
      network: 'bluesky',
      community: 'feed',
      text_tier: 'assisted_draft',
    });
    const brand = await build.row('accounts', {
      org_id,
      venue_id: whole.id,
      handle: '@editor',
      standing: 'good',
      is_brand_account: true,
      first_used_at: build.at(-60 * day),
    });
    const at = { venue_id: feed.id, account_id: brand.id };
    for (const kind of ['post_api', 'reply_api']) {
      await world.standing({ ...at, kind, caps: { per_day: 1, per_week: 3 } }, await examples(at));
    }
    const text = async (answers_url: string | null) => {
      const version = await world.draft(at);
      await world.change('drafts', { answers_url }, version.draft_id);
      return version;
    };
    const post = await text(null);
    expect(await waits(world.post(post, at))).toBe(inside);
    const url = 'https://bsky.example/post/1';
    await buildPlacement(build, {
      org_id,
      product_id: product.id,
      ...at,
      draft_version_id: post.id,
      url,
    });
    const reply = async (answers_url: string | null) =>
      waits(world.post(await text(answers_url), { ...at, standing_kind: 'reply_api' }));
    expect(await reply(url)).toBe(inside);
    expect(await reply('https://bsky.example/post/of-somebody-else')).toBe(outside);
    // A reply that does not say what it answers is not known to be under an own post.
    expect(await reply(null)).toBe(outside);
  });
});

describe('email_answer', () => {
  it('covers the four details that the kind may name, and nothing that is a complaint, hostile or unsure', async () => {
    const mail = await mailWorld();
    const mailPlace = await world.placeWith();
    await world.standing(
      {
        kind: 'email_answer',
        venue_id: mailPlace.id,
        account_id: null,
        mailbox_id: mail.mailbox.id,
        caps: { per_day: 5 },
        scope: { campaign: null, reply_details: ['later', 'asks_question'] },
      },
      await examples({ venue_id: mailPlace.id, text_kind: 'email_answer' }),
    );
    const person = await mail.personWith();
    const cases: [object, string][] = [
      [{ reply_kind: 'not_now', reply_detail: 'later' }, inside],
      [{ reply_kind: 'interested', reply_detail: 'asks_question' }, inside],
      [{ reply_kind: 'not_now', reply_detail: 'declines' }, outside],
      [{ reply_kind: 'interested', reply_detail: 'wants_to_go_on' }, outside],
      [{ reply_kind: 'not_now', reply_detail: 'later', sort_confidence: '0.69' }, outside],
      [{ reply_kind: 'not_now', reply_detail: 'later', sorted_by: null }, outside],
      [{ reply_kind: 'not_now', reply_detail: 'later', is_hostile: true }, 'never_standing'],
      [{ reply_kind: 'not_now', reply_detail: 'later', is_complaint: true }, 'never_standing'],
      [{ reply_kind: 'unsubscribe', reply_detail: 'complaint' }, 'never_standing'],
    ];
    for (const [message, expected] of cases) {
      const thread = await world.build.row('mail_threads', {
        org_id: world.org_id,
        mailbox_id: mail.mailbox.id,
        lead_id: person.lead_id,
        lead_person_id: person.id,
        gmail_thread_id: `thread-${world.build.next()}`,
        state: 'needs_answer',
      });
      await world.build.row('mail_messages', {
        org_id: world.org_id,
        thread_id: thread.id,
        gmail_message_id: 'message',
        direction: 'inbound',
        happened_at: world.build.at(),
        sorted_by: 'model',
        sort_confidence: '0.9',
        ...message,
      });
      const version = await world.draft({
        venue_id: mailPlace.id,
        text_kind: 'email_answer',
        mail_thread_id: thread.id,
      });
      const item: ReleaseItem = {
        payload: { to: person.email, text: version.text },
        product_id: world.product.id,
        draft_version_id: version.id,
        record: { kind: 'mail_thread', id: thread.id },
        standing_kind: 'email_answer',
        text_kind: 'email_answer',
        venue_id: mailPlace.id,
        mailbox_id: mail.mailbox.id,
        route: 'api',
      };
      expect(await waits(item, 'thread.reply_send'), JSON.stringify(message)).toBe(expected);
    }
  });
});

describe('the address that a mail is really sent to', () => {
  async function thread(from: string) {
    const mail = await mailWorld();
    const mailPlace = await world.placeWith();
    const standing = await world.standing(
      {
        kind: 'email_answer',
        venue_id: mailPlace.id,
        account_id: null,
        mailbox_id: mail.mailbox.id,
        caps: { per_day: 5 },
        scope: { campaign: null, reply_details: ['later'] },
      },
      await examples({ venue_id: mailPlace.id, text_kind: 'email_answer' }),
    );
    // A colleague answered: the thread is of a company, and of nobody there that we know.
    const { lead_id } = await mail.personWith();
    const held = await world.build.row('mail_threads', {
      org_id: world.org_id,
      mailbox_id: mail.mailbox.id,
      lead_id,
      gmail_thread_id: `thread-${world.build.next()}`,
      state: 'needs_answer',
    });
    await world.build.row('mail_messages', {
      org_id: world.org_id,
      thread_id: held.id,
      gmail_message_id: 'message',
      direction: 'inbound',
      happened_at: world.build.at(),
      sorted_by: 'model',
      sort_confidence: '0.9',
      reply_kind: 'not_now',
      reply_detail: 'later',
    });
    const version = await world.draft({
      venue_id: mailPlace.id,
      text_kind: 'email_answer',
      mail_thread_id: held.id,
    });
    const item: ReleaseItem = {
      payload: { to: from, text: version.text },
      product_id: world.product.id,
      draft_version_id: version.id,
      record: { kind: 'mail_thread', id: held.id },
      standing_kind: 'email_answer',
      text_kind: 'email_answer',
      venue_id: mailPlace.id,
      mailbox_id: mail.mailbox.id,
      route: 'api',
    };
    return { ...mail, standing, version, item };
  }
  const suppress = (value: string) =>
    world.build.row('suppression', { org_id: world.org_id, kind: 'address', value, source: 'opt_out_link' });

  it('is held against the do-not-contact list when it is asked for and when it leaves', async () => {
    const { item, standing, version } = await thread('Ann <colleague@c.example>');
    await suppress('elsewhere@c.example');
    expect(await waits(item, 'thread.reply_send')).toBe(inside);
    const [id = ''] = (
      await world.asWorker((desk) =>
        finishReading(
          desk,
          { draft_version_id: version.id, standing_approval_id: standing.id },
          { said: 'agreed' },
        ),
      )
    ).released;
    const leave = () => world.asWorker((desk) => mayLeave(desk, { approval_id: id, payload: item.payload }));
    expect((await leave()).outcome).toBe('go');
    await suppress('colleague@c.example');
    expect((await leave()).outcome).toBe('skip');
    expect((await world.row(id)).state).toBe('cancelled');
    expect(await world.member.refused('thread.reply_send', item)).toMatchObject({ field: 'do_not_contact' });
  });

  it('counts an answer that was given up, though it never came to the step', async () => {
    const { standing, version, mailbox } = await thread('colleague@c.example');
    await world.flag(version, { mailbox_id: mailbox.id });
    expect((await world.standingRow(standing.id)).miss_streak).toBe(1);
  });

  it('is refused when it is not stated', async () => {
    const { item } = await thread('colleague@c.example');
    for (const to of [undefined, [], 'Ann', ['a@c.example', 'Ann']]) {
      const payload = { text: 'Hello', ...(to === undefined ? {} : { to }) };
      expect(await world.member.refused('thread.reply_send', { ...item, payload })).toMatchObject({
        reason: 'invalid',
        field: 'to',
      });
    }
  });

  it('is the one of the yes, also when the person has another address since', async () => {
    const mail = await mailWorld();
    const mailPlace = await world.placeWith();
    const person = await mail.personWith({ email: 'p@c.example' });
    const version = await world.draft({
      venue_id: mailPlace.id,
      text_kind: 'note',
      lead_person_id: person.id,
    });
    const item = {
      payload: { to: 'p@c.example', text: version.text },
      product_id: world.product.id,
      draft_version_id: version.id,
      record: { kind: 'lead_person', id: person.id },
      standing_kind: null,
      venue_id: mailPlace.id,
      mailbox_id: mail.mailbox.id,
    };
    const { approval } = (await world.member.call('outreach.note_send', item, {
      confirm: true,
    })) as unknown as { approval: { id: string; fingerprint: string } };
    await world.member.ok('approval.give', { approval_id: approval.id, fingerprint: approval.fingerprint });
    await world.change('lead_people', { email: 'new@c.example' }, person.id);
    await suppress('p@c.example');
    const leave = await world.asWorker((desk) =>
      mayLeave(desk, { approval_id: approval.id, payload: item.payload }),
    );
    expect(leave.outcome).toBe('skip');
  });
});

describe('review_reply', () => {
  it('covers the stars and the kinds it names, and never a hostile review', async () => {
    await world.standing(
      {
        kind: 'review_reply',
        scope: {
          listing: { store: 'app_store', product_source_id: null },
          star_range: { from: 4, to: 5 },
          review_kinds: ['praise', 'question'],
        },
        caps: { per_day: 1 },
      },
      await examples({ text_kind: 'review_reply' }),
    );
    const good = { store: 'app_store', stars: 5, kind: 'praise', hostile: false };
    const cases: [object, string][] = [
      [good, inside],
      [{ ...good, stars: 3 }, outside],
      [{ ...good, kind: 'request' }, outside],
      [{ ...good, kind: 'fault' }, outside],
      [{ ...good, store: 'google_play' }, outside],
      [{ ...good, kind: null, hostile: null }, outside],
      [{ ...good, hostile: null }, outside],
      [{ ...good, hostile: true }, 'never_standing'],
    ];
    for (const [review, expected] of cases) {
      const row = await world.build.row('store_reviews', {
        org_id: world.org_id,
        product_id: world.product.id,
        external_review_id: `review-${world.build.next()}`,
        written_at: world.build.at(-day),
        sorted_at: 'kind' in review && review.kind === null ? null : world.build.at(),
        ...(review as { store: string; stars: number }),
      });
      const version = await world.draft({ text_kind: 'review_reply' });
      const item = world.post(version, {
        standing_kind: 'review_reply',
        text_kind: 'review_reply',
        record: { kind: 'store_review', id: row.id },
      });
      expect(await waits(item), JSON.stringify(review)).toBe(expected);
    }
  });
});

describe('listing_change', () => {
  it('covers the fields and the language it names', async () => {
    const listing = await world.build.row('store_listings', {
      org_id: world.org_id,
      product_id: world.product.id,
      store: 'app_store',
      locale: 'en-US',
      fields: {},
      read_via: 'api',
      read_at: world.build.at(),
    });
    await world.standing(
      {
        kind: 'listing_change',
        route: 'api',
        scope: {
          listing: { store: 'app_store', product_source_id: null },
          locale: 'en-US',
          fields: ['subtitle', 'keywords'],
        },
      },
      await examples({ text_kind: 'store_listing' }),
    );
    const change = async (fields: object, record = listing.id) => {
      const version = await world.draft({ text_kind: 'store_listing' });
      await world.app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
        await trx
          .updateTable('draft_versions')
          .set({ fields: json(fields as never) })
          .where('id', '=', version.id)
          .execute();
      });
      return world.post(version, {
        standing_kind: 'listing_change',
        text_kind: 'store_listing',
        record: { kind: 'store_listing', id: record },
      });
    };
    expect(await waits(await change({ subtitle: 'New' }))).toBe(inside);
    expect(await waits(await change({ subtitle: 'New', description: 'New' }))).toBe(outside);
    expect(await waits(await change({}))).toBe(outside);
    expect(await waits(await change({ subtitle: 'New' }, world.account.id))).toBe(outside);
  });
});

describe('directory_form', () => {
  it('covers one approved listing text, in places of one kind', async () => {
    const directory = await world.placeWith({ directory_kind: 'startup_directory', post_route: 'browser' });
    const text = await world.draft({ venue_id: directory.id, text_kind: 'directory_listing' });
    const standing = await world.standing(
      {
        kind: 'directory_form',
        venue_id: null,
        caps: { per_day: 5 },
        scope: { directory_kind: 'startup_directory', listing_text: text.id },
      },
      await examples({ venue_id: directory.id, text_kind: 'directory_listing' }),
    );
    const form = (version: { id: string; text: string }, venue_id = directory.id) =>
      world.post(version, {
        payload: { venue_id, account_id: world.account.id, route: 'browser', fields: { text: version.text } },
        standing_kind: 'directory_form',
        text_kind: 'directory_listing',
        venue_id,
        route: 'browser',
      });
    const first = (await world.member.call('approval.request', form(text), { confirm: true })) as unknown as {
      approval: { id: string; fingerprint: string };
    };
    // Nobody has approved the text yet, so its first use waits.
    expect((await world.row(first.approval.id)).waits_because).toBe(outside);
    await world.member.ok('approval.give', {
      approval_id: first.approval.id,
      fingerprint: first.approval.fingerprint,
    });
    const second = await world.placeWith({ directory_kind: 'startup_directory', post_route: 'browser' });
    expect(await waits(form(text, second.id))).toBe(inside);
    // Asked for before the second was read: neither takes the turn of the other.
    const third = await world.placeWith({ directory_kind: 'startup_directory', post_route: 'browser' });
    expect(await waits(form(text, third.id))).toBe(inside);
    const releasedNow = await world.asWorker((desk) =>
      finishReading(
        desk,
        { draft_version_id: text.id, standing_approval_id: standing.id },
        { said: 'agreed' },
      ),
    );
    expect(releasedNow.released).toHaveLength(2);
    const send = async (id: string, venueId: string) => {
      const leave = await world.asWorker((desk) =>
        mayLeave(desk, { approval_id: id, payload: form(text, venueId).payload }),
      );
      expect(leave.outcome).toBe('go');
      await world.asWorker((desk) => beginSending(desk, id));
      await world.asWorker((desk) => markSent(desk, id));
    };
    await send(first.approval.id, directory.id);
    expect((await world.app.find('drafts', text.draft_id))?.state).toBe('sent');
    // The text left once. It still goes to the others, and to a new one, and to no place twice.
    for (const id of releasedNow.released) await send(id, String((await world.row(id)).venue_id));
    const fourth = await world.placeWith({ directory_kind: 'startup_directory', post_route: 'browser' });
    expect(await waits(form(text, fourth.id))).toBe(inside);
    const twice = {
      ...form(text),
      payload: { ...form(text).payload, account_id: null },
    };
    expect((await world.member.refused('approval.request', twice)).reason).toBe('state');
    const other = await world.placeWith({ directory_kind: 'agency_directory', post_route: 'browser' });
    expect(await waits(form(text, other.id))).toBe(outside);
    const another = await world.draft({ venue_id: directory.id, text_kind: 'directory_listing' });
    expect(await waits(form(another))).toBe(outside);
  });
});

describe('browser_post', () => {
  it('needs "Let the platform post here as me", also at the moment of leaving', async () => {
    const override = await world.build.row('org_venue_overrides', {
      org_id: world.org_id,
      venue_id: world.place.id,
      autopost: { [world.account.id]: { by: people.dana.membershipId, at: '2027-01-12T09:00:00.000Z' } },
    });
    const scope = { kind: 'browser_post', caps: { per_day: 1 } };
    expect(
      (
        await world.member.refused('standing.propose', {
          ...world.proposal,
          ...scope,
          caps: { per_week: 2 },
          examples: [],
        })
      ).reason,
    ).toBe('guardrail');
    const { id } = await world.standing(scope);
    const version = await world.draft();
    const item = world.post(version, {
      payload: { account_id: world.account.id, text: version.text },
      standing_kind: 'browser_post',
      route: 'browser',
    });
    expect(await waits(item, 'browser.act', world.agent)).toBe(inside);
    const [rowId = ''] = (
      await world.asWorker((desk) =>
        finishReading(desk, { draft_version_id: version.id, standing_approval_id: id }, { said: 'agreed' }),
      )
    ).released;
    const leave = () =>
      world.asWorker((desk) => mayLeave(desk, { approval_id: rowId, payload: item.payload }));
    expect((await leave()).outcome).toBe('go');
    await world.change('org_venue_overrides', { autopost: json({}) }, override.id);
    expect((await leave()).outcome).toBe('never');
    expect((await world.row(rowId)).state).toBe('cancelled');
    expect(await world.asWorker((desk) => pauseAutopost(desk, world.place.id, world.account.id))).toEqual([
      id,
    ]);
    expect((await world.standingRow(id)).state).toBe('paused');
  });
});

describe('an answer in a conversation', () => {
  it("never covers one to a hostile message or to a moderator's note", async () => {
    await world.standing(
      { kind: 'reply_api', scope: { text_kinds: ['reply'], campaign: null } },
      await examples({ text_kind: 'reply' }),
    );
    for (const [reply_kind, expected] of [
      ['question', inside],
      ['hostile', 'never_standing'],
      ['moderator_note', 'never_standing'],
      [null, outside],
    ] as const) {
      const n = world.build.next();
      const opportunity = await world.build.row('opportunities', {
        org_id: world.org_id,
        product_id: world.product.id,
        venue_id: world.place.id,
        url: `https://place.example/${n}`,
        conversation_key: `conversation-${n}`,
        origin: 'reply',
        reply_kind,
      });
      const task = await world.build.row('tasks', {
        org_id: world.org_id,
        product_id: world.product.id,
        opportunity_id: opportunity.id,
        kind: 'communities.community_reply',
        engine: 'communities',
        title: 'Answer',
        reason: 'Somebody asked',
        due_date: '2027-01-12',
      });
      const version = await world.draft({ text_kind: 'reply', task_id: task.id });
      const item = world.post(version, { standing_kind: 'reply_api', text_kind: 'reply', task_id: task.id });
      expect(await waits(item), String(reply_kind)).toBe(expected);
      // The same when the caller leaves the task out, or names a harmless one: the draft knows its own.
      const again = await world.draft({ text_kind: 'reply', task_id: task.id });
      const unnamed = world.post(again, { standing_kind: 'reply_api', text_kind: 'reply' });
      expect(await waits(unnamed), `${reply_kind}, unnamed`).toBe(expected);
      const harmless = await world.build.row('tasks', {
        org_id: world.org_id,
        product_id: world.product.id,
        kind: 'communities.community_reply',
        engine: 'communities',
        title: 'Another',
        reason: 'Another',
        due_date: '2027-01-12',
      });
      const third = await world.draft({ text_kind: 'reply', task_id: task.id });
      const misnamed = { ...world.post(third), standing_kind: 'reply_api', text_kind: 'reply' } as const;
      expect(await waits({ ...misnamed, task_id: harmless.id }), `${reply_kind}, misnamed`).toBe(expected);
      // And when there is no task, and the draft only says which address it answers.
      const fourth = await world.draft({ text_kind: 'reply' });
      await world.change('drafts', { answers_url: `https://place.example/${n}` }, fourth.draft_id);
      const bare = world.post(fourth, { standing_kind: 'reply_api', text_kind: 'reply' });
      expect(await waits(bare), `${reply_kind}, bare`).toBe(expected);
    }
  });
});

describe('the budget', () => {
  it('takes only whole and positive amounts', async () => {
    const { id } = await world.standing();
    await expect(world.asWorker((desk) => spend(desk, id, -1))).rejects.toThrow('Not a cost');
    await expect(world.asWorker((desk) => spend(desk, id, 0.5))).rejects.toThrow('Not a cost');
  });
});
