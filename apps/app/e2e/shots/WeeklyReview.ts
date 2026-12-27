/** The week of the sample: what went out, one held item, one decision, one question and one post by hand. */
import { buildApproval } from '../../../../packages/testing/src/builders/draft.ts';
import { buildPlan, buildPlanItem, buildTask } from '../../../../packages/testing/src/builders/plans.ts';
import { buildProductProfile } from '../../../../packages/testing/src/builders/product.ts';
import { json } from '../../../../services/db/src/index.ts';
import { codonic, days, type Fill, type Platform } from '../support/index.ts';
import { runAlone } from './StandingApprovals.ts';

const org_id = codonic.id;
export const question = 'Does hopsesh run on Windows?';

export async function oneWeek(platform: Platform) {
  const { build } = platform.app;
  const world = await runAlone(platform);
  const product_id = world.product.id;
  const { version } = await world.text(world.bluesky, {
    title: 'What 0.9 does for a brew day',
    body: 'hopsesh 0.9 is twice as fast on a brew day.',
  });
  await buildApproval(build, {
    draft_version_id: version.id,
    org_id,
    product_id,
    held_under_id: world.working.id,
    waits_because: 'second_reader',
    second_reader: 'disagreed',
    second_reader_reason: 'It says "twice as fast", and no fact says that.',
    created_at: new Date('2027-01-06T10:00:00Z'),
  });
  const plan = await buildPlan(build, { org_id, product_id });
  const decided = await buildPlanItem(build, {
    org_id,
    product_id,
    plan_id: plan.id,
    title: 'Write the page on dry hopping before the one on water',
    state: 'accepted',
    defaulted_at: new Date('2027-01-08T09:00:00Z'),
  });
  await buildProductProfile(build, {
    org_id,
    product_id,
    questions: json([
      {
        id: 'windows',
        question,
        why: 'The release note could say where it runs',
        claim: 'hopsesh runs on Windows.',
        answer_by: build.at(days(1)),
      },
    ]) as never,
  });
  await buildTask(build, {
    org_id,
    product_id,
    kind: 'communities.community_post',
    title: 'Answer the thread about brew logs in r/homebrewing',
    state: 'needs_person',
    queue_group: 'post_by_hand',
    due_date: '2027-01-13',
  });
  return { ...world, decided };
}

const fill: Fill = async (platform) => {
  await oneWeek(platform);
};
export default fill;
