/** The standing approvals of the sample week, for the tests of the three screens that show them. */
import { guardrailChecks } from '@superseo/api-contract/manifest/guardrails';
import { approvalSchema } from '@superseo/api-contract/ops/main/approval';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { standingApprovalSchema } from '@superseo/api-contract/ops/main/standing';
import type { DataOf } from '@superseo/screens/define';
import { fixedId, ok } from '@superseo/screens/testing';
import { record, sample } from '../ApprovalDetail/sample.ts';

export type Standing = DataOf<'main', 'standing.list'>['items'][number];
export type Detail = DataOf<'main', 'standing.get'>;
export type Released = DataOf<'main', 'standing.release_list'>['items'][number];

export const ids = {
  bluesky: fixedId('standing', 'bluesky'),
  mastodon: fixedId('standing', 'mastodon'),
  nordic: fixedId('standing', 'nordic'),
  hopsesh: fixedId('product', 'hopsesh'),
  mrfix: fixedId('product', 'mrfix'),
  blueskyPlace: fixedId('venue', 'bluesky'),
  mastodonPlace: fixedId('venue', 'mastodon'),
  emailPlace: fixedId('venue', 'email'),
  account: fixedId('account', 'hopsesh'),
  mailbox: fixedId('mailbox', 'dana'),
  run: fixedId('run', 'proposal'),
  note: fixedId('approval', 'note'),
  notePlaced: fixedId('placement', 'note'),
  draft: fixedId('draft', 'one'),
} as const;
export const hash = '5f1d0c7a9b3e44d2a1b0c9d8e7f60514233241506f7e8d9c0b1a2f3e4d5c6b7a';
export const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };
export const omar = { id: fixedId('membership', 'omar'), name: 'Omar Haddad', via: null };
export const supervisor = { id: null, name: 'MrFix supervisor', via: null };

const hopsesh = { id: ids.hopsesh, name: 'hopsesh' };
const mrfix = { id: ids.mrfix, name: 'MrFix' };
export const blueskyPlace = {
  id: ids.blueskyPlace,
  name: 'Bluesky',
  network: 'bluesky',
  community: null,
};
export const mastodonPlace = {
  id: ids.mastodonPlace,
  name: 'Mastodon',
  network: 'mastodon',
  community: null,
};
const account = { id: ids.account, handle: '@hopsesh.codonic.dev', label: 'hopsesh on Bluesky' };

export const standingOf = (more: Partial<Standing>): Standing =>
  record(standingApprovalSchema, {
    kind: 'post_api',
    state: 'active',
    product_id: ids.hopsesh,
    product: hopsesh,
    venue_id: ids.blueskyPlace,
    place: blueskyPlace,
    text_tier: 'draft_ok',
    account_id: ids.account,
    account,
    route: 'api',
    scope: { text_kinds: ['weekly_note', 'thread_reply'], campaign_id: null },
    sentence: 'Weekly notes, for hopsesh, in Bluesky, from @hopsesh.codonic.dev.',
    scope_hash: hash,
    fingerprint: '5f1d 0c7a 9b3e',
    caps: { per_day: 1, per_week: 4 },
    caps_count: 'Posts',
    used: { today: 0, this_week: 1 },
    budget_cents: 300,
    spent_cents: 52,
    starts_at: '2027-01-04T09:00:00.000Z',
    ends_at: '2027-02-01T12:00:00.000Z',
    proposed: {
      kind: 'person',
      by: dana,
      run_id: null,
      at: '2027-01-04T08:50:00.000Z',
      reason: 'I read each of these for a month and changed none.',
    },
    given_at: '2027-01-04T09:00:00.000Z',
    given_by: dana,
    went_out: { count: 4, last_at: '2027-01-11T10:00:00.000Z' },
    held: 2,
    may_approve: { allowed: true, why: null },
    ...more,
  });

export const working = standingOf({ id: ids.bluesky });
export const paused = standingOf({
  id: ids.mastodon,
  state: 'paused',
  kind: 'reply_api',
  venue_id: ids.mastodonPlace,
  place: mastodonPlace,
  sentence: 'Replies and weekly notes, for hopsesh, in Mastodon, from @hopsesh.codonic.dev.',
  went_out: { count: 3, last_at: '2027-01-09T13:05:00.000Z' },
  held: 0,
  paused: {
    at: '2027-01-09T16:40:00.000Z',
    by: null,
    reason: null,
    trip: 'removed',
    says: 'A post it released was removed by the place or its moderators',
    record: { kind: 'placement', id: ids.notePlaced },
    resume_refused_while: null,
    rule_read_at: null,
  },
  left_until: { until: '2027-01-14T12:00:00.000Z', by: dana },
  notice: { notification_id: fixedId('notification', 'mastodon'), event: 'standing.paused', urgency: 'stop' },
});
export const proposed = standingOf({
  id: ids.nordic,
  state: 'proposed',
  kind: 'email_first',
  product_id: ids.mrfix,
  product: mrfix,
  venue_id: ids.emailPlace,
  place: { id: ids.emailPlace, name: 'Email', network: 'email', community: null },
  account_id: null,
  account: null,
  mailbox_id: ids.mailbox,
  mailbox: { id: ids.mailbox, address: 'dana@reach.codonic.example' },
  scope: {
    campaign_id: null,
    lead_kind: 'buyer',
    audience_rule: {
      audience_id: fixedId('audience', 'studios'),
      traits: ['architecture studios of 3 to 20 people'],
      roles: ['founder'],
      disqualifiers: ['no website'],
    },
  },
  sentence: 'First emails and their follow-ups, for MrFix, from dana@reach.codonic.example.',
  caps: { per_day: 12, per_week: null },
  caps_count: 'New people',
  used: { today: 0, this_week: 0 },
  budget_cents: 1200,
  spent_cents: 0,
  starts_at: null,
  ends_at: '2027-02-08T12:00:00.000Z',
  given_at: null,
  given_by: null,
  went_out: { count: 0, last_at: null },
  held: 0,
  proposed: {
    kind: 'platform_agent',
    by: supervisor,
    run_id: ids.run,
    at: '2027-01-11T22:14:00.000Z',
    reason: 'You approved five emails of wave one as written.',
  },
});

export const counts = { proposed: 1, active: 1, paused: 1, ended: 0, declined: 0 };
export const approver = { rule: 'any_member' as const, members: [dana, omar] };
export const listed = (items: readonly Standing[], more: Partial<typeof counts> = {}) =>
  ok({ items, next_cursor: null, counts: { ...counts, ...more }, approver, choices: null });

/** The eight checks, each with where it stands. */
export const checksOf = (stands: 'pass' | 'fail' = 'pass') =>
  guardrailChecks.map(({ key }) => ({
    check: key,
    stands: key === 'fact_sheet' ? stands : ('pass' as const),
  }));

export type Asked = DataOf<'main', 'approval.list'>['items'][number];

/** A request as a list has it. */
export const requestOf = (more: Partial<Asked>): Asked =>
  record(approvalSchema, {
    id: ids.note,
    kind: 'standing',
    state: 'used',
    title: 'What is in 0.9, and when',
    product_id: ids.hopsesh,
    product: hopsesh,
    venue_id: ids.blueskyPlace,
    place: blueskyPlace,
    route: 'api',
    payload_hash: hash,
    fingerprint: 'aa11 bb22 cc33',
    text: { start: 'This week in hopsesh: 0.9 is planned for Thu 14 Jan.', length: 255 },
    created_at: '2027-01-08T09:00:00.000Z',
    second_reader: { said: 'agreed', reason: 'It says what the fact sheet says.', words: [] },
    ...more,
  });

export const releasedOf = (more: Partial<Released>): Released => ({
  ...requestOf({}),
  release_state: 'left',
  left_at: '2027-01-08T09:05:00.000Z',
  check_results: checksOf(),
  placement: {
    id: ids.notePlaced,
    state: 'live',
    url: 'https://bsky.example/post/1',
    posted_at: '2027-01-08T09:05:00.000Z',
    seen_live_at: '2027-01-08T09:06:00.000Z',
    last_checked_at: '2027-01-11T09:06:00.000Z',
    removed: null,
  },
  written_to: [],
  body: 'This week in hopsesh: 0.9 is planned for Thu 14 Jan.',
  fields: null,
  subject: null,
  answers: null,
  removal_source: null,
  ...more,
});
export const releases = (
  items: readonly Released[],
  outside?: readonly { from: string; source: string; read_at: string; text: string }[],
) => {
  const { length: left } = items;
  const data = {
    items,
    next_cursor: null,
    standing_approval: { id: ids.bluesky, kind: 'post_api' as const, sentence: working.sentence },
    counts: { left, leaves_later: 0, cancelled: 0, held: 0 },
  };
  return outside === undefined ? ok(data) : ok(data, { outside: [...outside] });
};

const productOf = (id: string, key: string, name: string) =>
  record(productRowSchema, { id, key, name, state: 'planned' });
/** The newest first, as the server lists them. */
export const products = ok(
  sample('product.list', {
    items: [productOf(ids.hopsesh, 'hopsesh', 'hopsesh'), productOf(ids.mrfix, 'mrfix', 'MrFix')],
    next_cursor: null,
  }),
);

const dates = {
  runs_alone_until: '2027-02-01T12:00:00.000Z',
  first_stop_at: '2027-01-14T12:00:00.000Z',
  first_stop: {
    product_id: ids.mrfix,
    stream: 'email',
    name: 'Email outreach',
    why: 'approvals_run_out' as const,
    at: '2027-01-14T12:00:00.000Z',
    move: { words: 'Give the standing approval', operation: null, record: null },
  },
};
export const horizon = ok({
  time_zone: 'UTC',
  ...dates,
  products: [
    { product_id: ids.mrfix, key: 'mrfix', name: 'MrFix', ...dates, streams: [] },
    {
      product_id: ids.hopsesh,
      key: 'hopsesh',
      name: 'hopsesh',
      runs_alone_until: '2027-02-01T12:00:00.000Z',
      first_stop_at: '2027-02-01T12:00:00.000Z',
      first_stop: null,
      streams: [],
    },
  ],
});
