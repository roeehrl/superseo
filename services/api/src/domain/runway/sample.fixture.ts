/**
 * The sample organization as far as "Runs alone until" reads it, in rows: chapter 26 section 2, chapter 28
 * section 6. No date of the outcome is in it. They come out of the rows.
 */
import { createWorld, idOf, type World } from '../machines/world.fixture.ts';

const membershipOf = idOf('membership');
export const day = 86_400_000;

export const products = { mrfix: idOf('product'), pad: idOf('pad'), hopsesh: idOf('hopsesh') } as const;
export const standing = {
  bluesky: idOf('standing bluesky'),
  mastodon: idOf('standing mastodon'),
  play: idOf('standing play'),
  x: idOf('standing x'),
  email: idOf('standing email'),
} as const;
export const mailboxId = idOf('mailbox');
export const campaignId = idOf('campaign mrfix');
const audienceId = idOf('audience mrfix');
export const venues = {
  bluesky: idOf('bluesky'),
  mastodon: idOf('mastodon'),
  play: idOf('google play'),
  x: idOf('x'),
  linkedin: idOf('linkedin'),
  reddit: idOf('reddit'),
  buyers: idOf('email buyers'),
} as const;

const examples = JSON.stringify(['one', 'two', 'three'].map((name) => ({ draft_version_id: idOf(name) })));
const hash = (words: string) => idOf(words).replaceAll('-', '').padEnd(64, '0');
const given = {
  given_by: membershipOf,
  given_at: new Date('2027-01-04T09:00:00Z'),
  starts_at: new Date('2027-01-04T09:00:00Z'),
  created_at: new Date('2027-01-03T09:00:00Z'),
  updated_at: new Date('2027-01-04T09:00:00Z'),
  ends_at: new Date('2027-02-01T09:00:00Z'),
  state: 'active',
};

export async function buildSample(world: World): Promise<void> {
  const { insert } = world;
  await insert('products', { id: products.pad, key: 'pad', name: 'Pad', state: 'planned' });
  await insert('products', { id: products.hopsesh, key: 'hopsesh', name: 'hopsesh', state: 'planned' });

  const names = { bluesky: 'Bluesky', mastodon: 'Mastodon', play: 'Google Play', x: 'X' };
  for (const [key, id] of Object.entries(venues)) {
    await insert('venues', {
      id,
      network: key,
      community: null,
      name: names[key as keyof typeof names] ?? key,
      text_tier: key === 'linkedin' || key === 'reddit' ? 'assisted_draft' : 'draft_ok',
      verify_state: 'verified',
      due_at: null,
      last_verified_at: world.at(0),
    });
  }
  for (const key of ['bluesky', 'mastodon', 'play', 'x'] as const) {
    await insert('connections', {
      id: idOf(`connection ${key}`),
      provider: key === 'play' ? 'google_play' : key,
      label: names[key],
      state: 'healthy',
      connected_at: world.at(-30 * day),
      // The access of an hour, that the platform renews by itself.
      access_ends_at: world.at(3_600_000),
      renews_itself: true,
    });
    await insert('accounts', {
      id: idOf(`account ${key}`),
      venue_id: venues[key],
      handle: `@${key}`,
      connection_id: idOf(`connection ${key}`),
      first_used_at: world.at(-30 * day),
      paused_at: null,
      removed_at: null,
    });
  }

  const approval = (key: keyof typeof standing, values: Record<string, unknown>) =>
    insert('standing_approvals', {
      id: standing[key],
      mailbox_id: null,
      route: 'api',
      fingerprint: hash(key),
      caps: JSON.stringify({ per_week: 4 }),
      budget_cents: 2_000,
      spent_cents: 300,
      spent_part_micros: 0,
      examples,
      ...given,
      ...values,
    });
  const posts = JSON.stringify({ text_kinds: ['reply', 'weekly_note'], campaign: null });
  const at = (key: 'bluesky' | 'mastodon' | 'play' | 'x', product_id: string, kind: string) => ({
    product_id,
    kind,
    venue_id: venues[key],
    account_id: idOf(`account ${key}`),
    scope: posts,
  });
  await approval('bluesky', at('bluesky', products.hopsesh, 'reply_api'));
  await approval('mastodon', {
    ...at('mastodon', products.hopsesh, 'post_api'),
    state: 'paused',
    trip: 'removed',
    paused_at: new Date('2027-01-09T15:40:00Z'),
    pause_reason: 'A post it released was removed',
  });
  await approval('x', at('x', products.pad, 'post_api'));
  await approval('play', {
    ...at('play', products.pad, 'review_reply'),
    scope: JSON.stringify({
      listing: { store: 'google_play', product_source_id: null },
      star_range: { from: 4, to: 5 },
      review_kinds: ['praise', 'question'],
    }),
  });
  await approval('email', {
    product_id: products.mrfix,
    kind: 'email_first',
    venue_id: venues.buyers,
    account_id: null,
    mailbox_id: mailboxId,
    scope: JSON.stringify({
      campaign: campaignId,
      lead_kind: 'buyer',
      audience_rule: { audience_id: audienceId, traits: ['wholesaler'], roles: [], disqualifiers: [] },
    }),
    state: 'proposed',
    given_by: null,
    given_at: null,
    starts_at: null,
    spent_cents: 0,
    ends_at: new Date('2027-02-08T09:00:00Z'),
  });

  await insert('connections', {
    id: idOf('connection gmail'),
    provider: 'gmail',
    kind: 'mail',
    label: 'dana@codonic.dev',
    state: 'healthy',
    connected_at: world.at(-30 * day),
    access_ends_at: null,
  });
  await insert('mailboxes', {
    id: mailboxId,
    connection_id: idOf('connection gmail'),
    owner_member_id: membershipOf,
    address: 'dana@codonic.dev',
    state: 'sending',
    consent_expires_at: null,
  });
  await insert('audiences', {
    id: audienceId,
    product_id: products.mrfix,
    state: 'confirmed',
    confirmed_at: world.at(0),
  });
  await insert('campaigns', {
    id: campaignId,
    product_id: products.mrfix,
    audience_id: audienceId,
    state: 'active',
  });
  const wave = (name: string, state: string) =>
    insert('sequences', {
      id: idOf(name),
      name,
      product_id: products.mrfix,
      campaign_id: campaignId,
      mailbox_id: mailboxId,
      lead_kind: 'buyer',
      state,
      cap_per_day: 10,
      not_before: null,
      not_after: new Date('2027-02-10T12:00:00Z'),
      approval_id: idOf(`approval ${name}`),
      payload_hash: Buffer.alloc(32),
    });
  await wave('wave one', 'running');
  await wave('wave two', 'waiting_for_approval');
  for (const position of [1, 2, 3]) {
    await insert('sequence_steps', {
      sequence_id: idOf('wave one'),
      position,
      subject: position === 1 ? 'Hello' : null,
      wait_days: position === 1 ? 0 : 3,
    });
  }
  const enroll = async (name: string, values: Record<string, unknown>, sendAt: string | null) => {
    const enrollment_id = await insert('sequence_enrollments', {
      sequence_id: idOf('wave one'),
      lead_person_id: idOf(`person ${name}`),
      stopped_reason: null,
      step_sent: 2,
      ...values,
    });
    if (sendAt === null) return;
    await insert('sequence_messages', {
      sequence_id: idOf('wave one'),
      enrollment_id,
      step_id: idOf('step three'),
      position: 3,
      state: 'planned',
      scheduled_at: new Date(sendAt),
    });
  };
  await enroll('today', { state: 'waiting' }, '2027-01-12T10:20:00Z');
  await enroll('tomorrow', { state: 'waiting' }, '2027-01-13T08:40:00Z');
  await enroll('last', { state: 'waiting' }, '2027-01-14T09:10:00Z');
  await enroll('done', { state: 'done', step_sent: 3 }, null);
  // She is away. Her step comes after her return, and nobody else waits for it.
  const back = new Date('2027-01-19T08:00:00Z');
  await enroll(
    'away',
    { state: 'held', held_reason: 'out_of_office', held_until: back },
    '2027-01-19T08:30:00Z',
  );

  const task = (id: string, values: Record<string, unknown>) =>
    insert('tasks', {
      id: idOf(id),
      campaign_id: null,
      plan_item_id: null,
      opportunity_id: null,
      venue_id: null,
      account_id: null,
      after_task_id: null,
      record_kind: null,
      record_id: null,
      due_date: '2027-01-13',
      due_time: null,
      state: 'scheduled',
      ...values,
    });
  await task('bluesky note', {
    product_id: products.hopsesh,
    kind: 'communities.community_reply',
    engine: 'communities',
    route: 'api',
    venue_id: venues.bluesky,
    account_id: idOf('account bluesky'),
  });
  await task('linkedin post', {
    product_id: products.hopsesh,
    kind: 'communities.community_post',
    engine: 'communities',
    route: 'api',
    venue_id: venues.linkedin,
    due_date: '2027-01-12',
    state: 'needs_person',
    queue_group: 'approve',
  });
  await task('reddit answer', {
    product_id: products.pad,
    kind: 'communities.community_reply',
    engine: 'communities',
    route: 'by_hand',
    venue_id: venues.reddit,
    state: 'needs_person',
    queue_group: 'post_by_hand',
  });
  await insert('budgets', {
    subject: 'product',
    period: 'month',
    product_id: products.pad,
    amount_micros: 100_000_000,
  });
  await insert('model_calls', {
    product_id: products.pad,
    run_id: null,
    cost_micros: 6_000_000,
    created_at: world.at(-10 * day),
  });
}

export { createWorld, idOf, type World };
