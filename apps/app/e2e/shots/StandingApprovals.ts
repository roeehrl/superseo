/**
 * The standing approvals of the sample week: one that works and ends on Thursday, one that stopped itself after a
 * removal, and one that is proposed with its three examples. The other pages that show them begin from here too.
 */
import {
  buildDraft,
  buildPlacement,
  buildStandingApproval,
} from '../../../../packages/testing/src/builders/draft.ts';
import { buildProduct } from '../../../../packages/testing/src/builders/product.ts';
import { buildAccount, buildVenue } from '../../../../packages/testing/src/builders/venue.ts';
import { json } from '../../../../services/db/src/index.ts';
import { codonic, days, type Fill, hours, type Platform, people } from '../support/index.ts';

const org_id = codonic.id;

export async function runAlone({ app }: Platform) {
  const { build, owner } = app;
  const change = (
    table: 'organizations' | 'drafts' | 'approvals' | 'standing_approvals',
    id: string,
    set: object,
  ) =>
    owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      await trx
        .updateTable(table as 'approvals')
        .set(set as never)
        .where('id', '=', id)
        .execute();
    });
  await change('organizations', org_id, { created_at: new Date('2026-11-02T09:00:00Z') });
  await buildProduct(build, { org_id, key: 'mrfix', name: 'MrFix', created_at: build.at(-days(60)) });
  const product = await buildProduct(build, {
    org_id,
    key: 'hopsesh',
    name: 'hopsesh',
    created_at: build.at(-days(50)),
  });

  const placeOf = async (network: string, name: string) => {
    const place = await buildVenue(build, {
      network,
      name,
      url: `https://${network}.example`,
      text_tier: 'draft_ok',
      verify_state: 'verified',
      post_route: 'api',
      reply_route: 'api',
      pacing: json({ account_per_day: 1, account_per_week: 4 }) as never,
    });
    const account = await buildAccount(build, {
      org_id,
      venue_id: place.id,
      handle: '@hopsesh.codonic.dev',
      label: `hopsesh on ${name}`,
      owner_id: people.dana.membershipId,
      standing: 'good',
      created_on: '2026-10-01',
      first_used_at: build.at(-days(60)),
    });
    return { place, account };
  };
  const bluesky = await placeOf('bluesky', 'Bluesky');
  const mastodon = await placeOf('mastodon', 'Mastodon');

  /** A text of the platform that passed its eight checks. */
  const text = async (
    where: typeof bluesky,
    { title, body, text_kind = 'weekly_note' }: { title: string; body: string; text_kind?: string },
  ) => {
    const made = await buildDraft(build, {
      org_id,
      product_id: product.id,
      venue_id: where.place.id,
      body,
      text_kind,
    });
    await change('drafts', made.draft.id, { title, account_id: where.account.id, route: 'api' });
    return made;
  };

  const examples = async (where: typeof bluesky) => {
    const ids = [];
    for (const n of [1, 2, 3])
      ids.push(
        (
          await text(where, {
            title: `What changed in hopsesh ${n}`,
            body: `hopsesh 0.${n} is out. It keeps the hop schedule of a brew beside its log, and warns before an addition is due.`,
            text_kind: 'changelog',
          })
        ).version.id,
      );
    return ids;
  };
  const given = {
    given_at: build.at(-days(12)),
    given_by: people.dana.membershipId,
    starts_at: build.at(-days(12)),
    examples: json(
      (await examples(bluesky)).map((draft_version_id) => ({ draft_version_id, checks: [] })),
    ) as never,
  };
  const common = { org_id, product_id: product.id, caps: { per_day: 1, per_week: 4 }, budget_cents: 300 };
  const working = await buildStandingApproval(build, {
    ...common,
    ...given,
    venue_id: bluesky.place.id,
    account_id: bluesky.account.id,
    scope: { text_kinds: ['weekly_note'], campaign: null },
    state: 'active',
    spent_cents: 52,
    ends_at: build.at(days(2) + hours(3)),
    created_at: build.at(-days(12)),
  });
  const paused = await buildStandingApproval(build, {
    ...common,
    ...given,
    kind: 'reply_api',
    venue_id: mastodon.place.id,
    account_id: mastodon.account.id,
    scope: { text_kinds: ['thread_reply'], campaign: null },
    state: 'active',
    ends_at: build.at(days(16)),
    created_at: build.at(-days(12)),
  });

  /** One that left under a standing approval at a moment, and what became of it. */
  const left = async (
    standing: { id: string },
    where: typeof bluesky,
    at: Date,
    said: { title: string; body: string; text_kind?: string },
    placed: object = {},
  ) => {
    const { version } = await text(where, said);
    const approval = await build.row('approvals', {
      org_id,
      product_id: product.id,
      kind: 'standing',
      state: 'used',
      operation: 'approval.request',
      asked_by_kind: 'platform_agent',
      payload: { text: said.body },
      payload_hash: version.id.replaceAll('-', '').repeat(2),
      draft_version_id: version.id,
      venue_id: where.place.id,
      account_id: where.account.id,
      route: 'api',
      text_kind: said.text_kind ?? 'weekly_note',
      standing_approval_id: standing.id,
      second_reader: 'agreed',
      second_reader_reason: 'It says what the fact sheet says, and nothing more.',
      leaves_at: at,
      use_by: new Date(at.getTime() + days(7)),
      used_at: at,
      created_at: at,
    });
    const placement = await buildPlacement(build, {
      org_id,
      product_id: product.id,
      venue_id: where.place.id,
      approval_id: approval.id,
      posted_at: at,
      ...placed,
    });
    return { approval, placement };
  };
  const notes = [
    [
      '2027-01-04T09:05:00Z',
      'Three ways to log a dry hop',
      'Three ways to log a dry hop, and the one that you can still read a month later.',
    ],
    [
      '2027-01-05T09:05:00Z',
      'What a brew log is for',
      'A brew log is for the second time you make a beer. Here is what we keep in ours.',
    ],
    [
      '2027-01-07T09:05:00Z',
      'What is in 0.9, and when',
      'This week in hopsesh: 0.9 is planned for Thu 14 Jan. It adds the schedule of a brew beside its log.',
    ],
  ] as const;
  for (const [at, title, body] of notes) await left(working, bluesky, new Date(at), { title, body });
  const removed = await left(
    paused,
    mastodon,
    new Date('2027-01-08T12:40:00Z'),
    {
      title: 'A reply about hop schedules',
      body: 'We keep the schedule beside the log for this reason: hopsesh.example/schedule',
      text_kind: 'thread_reply',
    },
    {
      state: 'removed',
      removed_at: new Date('2027-01-09T15:36:00Z'),
      removed_by_whom: 'moderator',
      removed_reason: 'Links in answers are not welcome here.',
    },
  );
  await change('standing_approvals', paused.id, {
    state: 'paused',
    paused_at: new Date('2027-01-09T15:40:00Z'),
    trip: 'removed',
    trip_record_kind: 'placement',
    trip_record_id: removed.placement.id,
  });

  const { standing_approval: proposed } = await app.as.member.ok('standing.propose', {
    product_id: product.id,
    kind: 'post_api',
    venue_id: bluesky.place.id,
    account_id: bluesky.account.id,
    scope: { text_kinds: ['changelog'], campaign_id: null },
    caps: { per_day: 1, per_week: 2 },
    budget_cents: 400,
    reason: 'You approved the last three of these as written, and changed no word.',
    examples: await examples(bluesky),
  });
  return { product, bluesky, mastodon, working, paused, proposed, removed, text, left, change };
}

const fill: Fill = async (platform) => {
  await runAlone(platform);
};
export default fill;
