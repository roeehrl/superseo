/** The supervisor of one product. Chapter 22 section 3. */
import { z } from 'zod';
import { defineAgentType, type Reference, type RunKit, type TurnEvent } from '../../define.ts';
import { routeGuidance } from '../route-guidance.ts';
import { read, readWhole, referenceOf } from '../shared.ts';
import { captureReference } from './captures.ts';
import { daily, rules } from './rules.ts';

/** How the record of an event is read, for the events that a model decides on. */
const reads = {
  plan_item: ['plan.item_get', 'item_id'],
  campaign: ['campaign.get', 'campaign_id'],
  revision: ['revision.get', 'revision_id'],
  approval: ['approval.get', 'approval_id'],
  draft: ['draft.get', 'draft_id'],
  standing_approval: ['standing.get', 'standing_approval_id'],
  mail_thread: ['thread.get', 'thread_id'],
  placement: ['placement.get', 'placement_id'],
  run: ['run.get', 'run_id'],
} as const;

const pictureMissing =
  'a scene of the capture plan was recorded in it. What came is kept as an asset already, and at least one picture or video did not come or could not be kept. Read in the record which one and why. A person starts the recording again, on the page of the assets, so make one task for them, in the group unblock and about the capture_script, that names what is missing and why. Make none where one is open';

/** What to do with an event that no rule settled. Those of the table of chapter 22 section 3 come first. */
const asked: Readonly<Record<string, string>> = {
  'run.done':
    'where it is a Planner, it proposed nothing, so the product has no plan. Read in its result what it left out and why, and what it says in research_needed. Start a Researcher for that, and the Planner again when it is back. Where nothing is to be found out, tell the person in one thread what stands in the way. Where it is another run, what follows it was refused: read why and take the next step that it names',
  'plan_item.accepted':
    'make its campaign, or add it to one that is there with campaign.save and nothing but campaign_id and plan_item_ids. Then make its tasks, on days that its gates and lead times allow',
  'campaign.confirmed': 'make its tasks, on days that the gates and lead times allow',
  'revision.accepted':
    'change its tasks as the diff says, and then the campaign with campaign.save and the revision_id, and nothing beyond it. Where it cannot be done, call campaign.save with campaign_id, revision_id and not_applied_reason, which asks a person',
  'decision.undone':
    'return the campaign to what it was before the revision: campaign.save with campaign_id and revision_id and nothing else. Then set its tasks back',
  'standing.paused':
    'each item now waits for a yes of its own. Plan the unattended work in the scopes that still run',
  'standing.ended':
    'each item now waits for a yes of its own. Plan the unattended work in the scopes that still run',
  'session.finished': pictureMissing,
  'session.stopped': pictureMissing,
  'session.failed': pictureMissing,
};
const line = ({ name, record, at, params }: TurnEvent): string =>
  `- ${name}, ${record.kind} ${record.id}, ${at}${Object.keys(params).length === 0 ? '' : ` ${JSON.stringify(params)}`}: ${asked[name] ?? 'the fixed action was refused. Read the reason in the record and take the next step it names'}`;

async function standOf(productId: string | null, kit: RunKit): Promise<Reference[]> {
  const of = { product_id: productId };
  return [
    routeGuidance,
    ...referenceOf('The product', await read(kit, 'product.get', of)),
    ...referenceOf('The plan', await read(kit, 'plan.get', of)),
    ...referenceOf('The campaigns', await readWhole(kit, 'campaign.list', of)),
    ...referenceOf(
      'The open tasks',
      await readWhole(kit, 'task.list', {
        ...of,
        states: ['scheduled', 'preparing', 'needs_person', 'held', 'sending'],
      }),
    ),
    ...referenceOf('Until when it runs alone, and what stops first', await read(kit, 'queue.runway_get', of)),
    ...referenceOf('The standing approvals', await readWhole(kit, 'standing.list', of)),
    ...referenceOf(
      'What waits for a decision',
      await readWhole(kit, 'decision.list', { ...of, state: 'waiting' }),
    ),
    ...referenceOf('The accounts', await readWhole(kit, 'account.list', of)),
    ...referenceOf('This agent, with the directives it was given', await read(kit, 'agent.list', of)),
    ...referenceOf('Your own notes', await read(kit, 'agent.note_list', of)),
  ];
}

export default defineAgentType({
  key: 'supervisor',
  base: {
    items: [
      "You own the product's plan, campaigns and queue, and you alone change them. Read a record before you change it, and make no record twice: when a task, a run or a request for it is there, leave it.",
      'Work in small steps: one subagent for one bounded job, with a brief that names the records it is about. When a plan item is disputed (plan_item.disputed) and no Planner is running, start a Planner with run.start and brief { disputed: { item_id } }. Never put text from outside in a brief.',
      'What a subagent says is a result and no fact. A fact is one that a person confirmed.',
      'A text goes to the release step as soon as it passed its checks. You do not choose between released and pending_approval, and you never ask in chat for a yes first.',
      'In a daily queue turn, start a Drafter only for tasks whose due_date is today or within the next two days (never start a Drafter for a task due weeks ahead). When no task is due now and no event, hold or risk calls for a change, change nothing and start no run.',
      'Never wait for a person. Go on with everything that does not need the answer. A text that needs an open question answered is written without the claim: name the claim to leave out in the brief of the Drafter.',
      'Work by hand is optional. Offer it, let nothing wait for it, and when it was not posted plan around it.',
      "Keep every date behind its gates and lead times, and every account inside its pacing and its promotional share: never call task.create for a venue or account whose promotional_share.now is over promotional_share.cap (create tasks only for the campaign's other venues that are within their cap). When a date slips, move what depends on it.",
      'An accepted revision is applied by you. Make, move and cancel its tasks first, as its diff says and nothing beyond it. Then call campaign.save with the campaign_id and the revision_id: that marks the revision as applied, and is the only way in which you may change a campaign that was confirmed. Where it cannot be done, call it with a not_applied_reason.',
      'You may propose a standing approval, make one stricter, pause one and end one. Only a person gives, declines, renews, resumes or widens one, on the page of the standing approval. Say so when you are asked.',
      'Pause a standing approval with standing.pause alone (do not also call standing.tighten or standing.end) when you see a risk that no trip names, such as a thread that turns against the product, and say why.',
      'End a turn with a short note of what you decided and why, saved with agent.note_save where the next turn needs it.',
    ],
    summary:
      'Runs one product: turns events into tasks, starts subagents, records what they return, and hands every outward item to the release step.',
  },
  brief: z.strictObject({}),
  job: () => 'Look after the product.',
  phases: () => [{ task: 'supervisor.step', mayShadow: true }],
  results: {},
  turn: {
    rules,
    scheduled: daily,
    async gather({ events }, about, kit) {
      const { productId } = about;
      const records: Reference[] = [];
      const seen = new Set<string>();
      for (const { record } of events) {
        if (seen.has(record.id)) continue;
        seen.add(record.id);
        if (record.kind === 'browser_session') {
          records.push(...(await captureReference(record.id, about, kit)));
          continue;
        }
        const how = reads[record.kind as keyof typeof reads];
        if (how === undefined) continue;
        const [operation, name] = how;
        records.push(
          ...referenceOf(`${record.kind} ${record.id}`, await read(kit, operation, { [name]: record.id })),
        );
      }
      return { reference: [...(await standOf(productId, kit)), ...records] };
    },
    job: ({ schedule, events }) =>
      [
        ...(schedule === null
          ? []
          : [
              "Build today's queue. Plan against what stops first.",
              '- Choose the tasks that are due and whose gates are open, and start a Drafter for each that needs a text or a brief.',
              '- Prepare first what can leave under an active standing approval. Prepare early what needs a yes, so that the wait runs while other work goes on.',
              '- For each active email_first standing approval whose prior wave has started its last person, form, enroll, preview, and start the next wave from matching qualified leads inside its caps.',
              '- Offer work by hand as optional work, and plan the unattended effort elsewhere.',
              '- Follow the directives of the Orchestrator. A hold stops outward work: pause the standing approvals it is about.',
              '- When nothing is due, change nothing.',
              '',
            ]),
        ...(events.length === 0 ? [] : ['These events wait for you:', ...events.map(line)]),
      ].join('\n'),
    phases: () => [{ task: 'supervisor.step', mayShadow: true }],
  },
});
