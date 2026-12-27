/** The Show HN of the mockup: a brief for a place that wants the person's own words, with one gate of three met. */
import { randomUUID } from 'node:crypto';
import { buildRun } from '../../../../packages/testing/src/builders/knowledge_agents.ts';
import { buildTask } from '../../../../packages/testing/src/builders/plans.ts';
import { buildFact, buildProduct } from '../../../../packages/testing/src/builders/product.ts';
import { buildVenue } from '../../../../packages/testing/src/builders/venue.ts';
import { json } from '../../../../services/db/src/index.ts';
import { codonic, days, type Fill, hours, people } from '../support/index.ts';

const facts = [
  'It continues a coding-agent session on another machine, or in another agent.',
  'Open source under the MIT licence. The repository is public.',
  'One install line, from a Homebrew tap or a Scoop bucket. No account and no sign-up.',
  'A CLI, a TUI and a desktop app. The desktop app and Windows are new in 0.9.',
  'Sessions move between your own machines over SSH. Nothing passes through a server of ours.',
  'A session with a running sub-process is paused, not moved.',
] as const;

const fill: Fill = async ({ app: { build } }) => {
  const org_id = codonic.id;
  const product = await buildProduct(build, { org_id, key: 'hopsesh', name: 'hopsesh' });
  const place = await buildVenue(build, {
    network: 'hacker_news',
    name: 'Hacker News',
    url: 'https://news.ycombinator.com/submit',
    text_tier: 'brief_only',
    tier_reason: 'Its rules ask for no generated text.',
    title_form: 'Starts with "Show HN:". 80 characters at most, no capitals and no adjectives.',
    works_there:
      'Something people can run, told in the first person with the detail a developer would ask for.',
    gets_removed: 'Posts that ask for votes, and a post that is deleted and made again.',
    disclosure_maker: json({ required: true, how: 'Say that you made it.' }) as never,
    rules: json([
      { text: 'Never ask for votes.', source_url: 'https://news.ycombinator.com/newsguidelines.html' },
      { text: 'No generated text.', source_url: 'https://news.ycombinator.com/showhn.html' },
    ]) as never,
    last_verified_at: build.at(-days(8)),
  });
  const rows = [];
  for (const statement of facts)
    rows.push(
      await buildFact(build, {
        org_id,
        product_id: product.id,
        statement,
        state: 'confirmed',
        confirmed_by: people.dana.membershipId,
        confirmed_at: build.at(-days(30)),
      }),
    );
  const run = await buildRun(build, {
    org_id,
    product_id: product.id,
    agent_type: 'drafter',
    state: 'done',
  });
  const gate = { needs: '', opens_on: null, value: null, record: null, answered_by: null };
  const checked_at = build.at(-hours(2)).toISOString();
  const task = await buildTask(build, {
    org_id,
    product_id: product.id,
    venue_id: place.id,
    kind: 'communities.launch_post',
    engine: 'communities',
    title: 'Show HN for 0.9',
    reason: 'The 0.9 launch',
    route: 'by_hand',
    text_tier: 'brief_only',
    state: 'held',
    held_reason: 'It waits for its gates.',
    due_date: '2027-01-14',
    due_time: '15:00',
    window_ends_at: new Date('2027-01-14T17:00:00Z'),
    gates: json([
      {
        ...gate,
        id: randomUUID(),
        key: 'demo_recorded',
        says: 'The demo is recorded.',
        state: 'met',
        evidence: 'A 40-second recording sits at the top of the README since Mon 11 Jan.',
        checked_at,
      },
      {
        ...gate,
        id: randomUUID(),
        key: 'install_tested',
        says: 'The install line is tested.',
        state: 'not_met',
        value: 'v0.9.0',
        evidence: 'macOS and Linux passed on 10 Jan. Windows 11 was not run.',
        checked_at,
      },
      {
        ...gate,
        id: randomUUID(),
        key: 'release_tagged',
        says: 'The release is tagged.',
        state: 'not_met',
        value: 'v0.9.0',
        opens_on: '2027-01-14',
        evidence: 'The newest tag is v0.8.2.',
        checked_at,
      },
    ]) as never,
    gates_checked_at: build.at(-hours(2)),
  });
  const draft = await build.row('drafts', {
    org_id,
    product_id: product.id,
    venue_id: place.id,
    task_id: task.id,
    kind: 'brief',
    route: 'by_hand',
    text_kind: 'launch_post',
    title: 'Show HN for 0.9',
    state: 'ready',
  });
  await build.row('draft_versions', {
    org_id,
    draft_id: draft.id,
    version: 1,
    author_kind: 'platform_agent',
    author_agent_type: 'drafter',
    run_id: run.id,
    brief: json({
      structure: [
        'Who you are, and that you made it.',
        'The problem, and where you ran into it yourself.',
        'How it works, with the detail a developer would ask for.',
        'What it does not do yet. Say it before someone else does.',
        'How to try it with no sign-up. One install line.',
        'An open question: what feedback you want.',
      ],
      timing: 'Thursday, 15:00 to 17:00 UTC. The window is set by the two hours that you can stay.',
      do_not: [
        'Do not leave. Answer every comment in the first two hours.',
        'No comments from people you know. A friendly first comment reads as a planted one.',
        'Do not delete and post again.',
      ],
    }) as never,
    facts_used: json(rows.slice(0, 5).map(({ id }) => ({ fact_id: id }))) as never,
    check_state: 'passed',
  });
};
export default fill;
