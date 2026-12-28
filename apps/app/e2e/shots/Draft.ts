/** The post of the mockup: version 2 waits for a yes, and version 3 has a claim that no fact says. */

import { guardrailChecks } from '../../../../packages/api-contract/src/manifest/guardrails.ts';
import { buildApproval, buildLink } from '../../../../packages/testing/src/builders/draft.ts';
import { buildRun } from '../../../../packages/testing/src/builders/knowledge_agents.ts';
import { buildProduct } from '../../../../packages/testing/src/builders/product.ts';
import { buildAccount, buildVenue } from '../../../../packages/testing/src/builders/venue.ts';
import { json } from '../../../../services/db/src/index.ts';
import { codonic, type Fill, hours, people } from '../support/index.ts';

const claim = 'cuts review time in half';
const texts = [
  'MrFix is a review tool for architects. It reads a plan set before submission and returns findings.\n\nHere is how small studios check a set: mrfix.example/guides/plan-set-qa',
  'A door tag says D-14 on the plan and D-41 in the schedule. Nobody sees it until the frame arrives on site.\n\nMost small studios have no one whose job is QA. The set goes out when the deadline says so.\n\nI make MrFix: it reviews a plan set before submission and returns findings a reviewer accepts or returns.\n\nWe wrote down how small studios check a set, with or without us: mrfix.example/guides/plan-set-qa',
  `A door tag says D-14 on the plan and D-41 in the schedule. Nobody sees it until the frame arrives on site. I have stood next to that frame.\n\nMost small studios have no one whose job is QA. The set goes out when the deadline says so.\n\nI make MrFix. It reviews a plan set before submission and returns findings a reviewer accepts or returns, and it ${claim}.\n\nHere is how small studios check a set, with or without us: mrfix.example/guides/plan-set-qa`,
] as const;
const notes = [
  'First draft, from the campaign brief and 5 facts.',
  'Opens with what goes wrong on site, as the Reviewer asked.',
  'Edited by hand. One line of my own, one new claim.',
] as const;

const fill: Fill = async ({ app: { build } }) => {
  const org_id = codonic.id;
  const product = await buildProduct(build, { org_id, key: 'mrfix', name: 'MrFix' });
  const place = await buildVenue(build, {
    network: 'linkedin',
    name: 'LinkedIn',
    url: 'https://www.linkedin.com',
    post_route: 'api',
    reply_route: 'api',
    text_tier: 'draft_ok',
    tier_reason:
      'Posting through the official permission is allowed. No browser ever writes on this network.',
    rules: json([
      {
        text: 'No engagement bait, and nobody is tagged who did not ask.',
        source_url: 'https://www.linkedin.com/legal',
      },
    ]) as never,
    last_verified_at: build.at(-hours(8 * 24)),
  });
  const account = await buildAccount(build, {
    org_id,
    venue_id: place.id,
    handle: 'dana-reyes',
    label: 'Dana Reyes, personal profile',
    owner_id: people.dana.membershipId,
    standing: 'good',
  });
  const link = await buildLink(build, {
    org_id,
    product_id: product.id,
    tag: 'pl_7f3a',
    destination: 'https://mrfix.example/guides/plan-set-qa',
    url: 'https://mrfix.example/guides/plan-set-qa?utm_source=linkedin&utm_medium=post&utm_content=pl_7f3a',
  });
  const run = await buildRun(build, {
    org_id,
    product_id: product.id,
    agent_type: 'drafter',
    state: 'done',
  });
  const draft = await build.row('drafts', {
    org_id,
    product_id: product.id,
    venue_id: place.id,
    account_id: account.id,
    link_id: link.id,
    route: 'api',
    text_kind: 'post',
    title: 'The door tag on the plan',
    state: 'waiting_approval',
  });
  const versions = [];
  for (const [at, body] of texts.entries()) {
    const isMine = at === 2;
    const version = await build.row('draft_versions', {
      org_id,
      draft_id: draft.id,
      version: at + 1,
      ...(isMine
        ? { author_kind: 'person', author_id: people.dana.membershipId }
        : { author_kind: 'platform_agent', author_agent_type: 'drafter', run_id: run.id }),
      body,
      note: notes[at],
      check_state: isMine ? 'flagged' : 'passed',
      checked_at: build.at(-hours(3 - at)),
      created_at: build.at(-hours(3 - at)),
    });
    versions.push(version);
    for (const { key } of guardrailChecks) {
      const isStopped = isMine && key === 'fact_sheet';
      await build.row('guardrail_checks', {
        org_id,
        product_id: product.id,
        draft_version_id: version.id,
        check_key: key,
        result: isStopped ? 'fail' : isMine && key === 'reviewer' ? 'pending' : 'pass',
        ...(isStopped
          ? {
              flags: json([
                {
                  id: 'half',
                  flag: 'claim_not_on_sheet',
                  words: claim,
                  rule: { id: 'fact_sheet.claim', version: '1' },
                  text: 'No confirmed fact on the sheet says this.',
                  level: 'fail',
                  can_override: false,
                },
              ]) as never,
            }
          : {}),
      });
    }
  }
  await buildApproval(build, {
    org_id,
    product_id: product.id,
    draft_version_id: versions[1]?.id as string,
    venue_id: place.id,
    account_id: account.id,
    route: 'api',
  });
};
export default fill;
