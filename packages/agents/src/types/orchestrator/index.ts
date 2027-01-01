/** One for each organization: it shares the budget and the person's attention between the products. Chapter 22 section 2. */
import { z } from 'zod';
import { defineAgentType, type Rule, type RunAbout, type RunKit, type TurnEvent } from '../../define.ts';
import { read, readWhole, referenceOf, rowsOf, textOf } from '../shared.ts';

const byModel: Rule = async () => 'model';

/** A connection of one product is its supervisor's. */
const whenShared: Rule = async (event, _about, kit) => {
  const connection = (await read(kit, 'connection.get', { connection_id: event.record.id }))?.data ?? null;
  const { product_ids } = connection ?? {};
  return Array.isArray(product_ids) && product_ids.length > 1 ? 'model' : 'settled';
};

/** An account of one product is its supervisor's. */
const whenAccountShared: Rule = async (event, _about, kit) => {
  const account = (await read(kit, 'account.get', { account_id: event.record.id }))?.data ?? null;
  if (account === null) return 'settled';
  const productIds = account.product_ids;
  if (Array.isArray(productIds)) return productIds.length > 1 ? 'model' : 'settled';
  const placements = rowsOf(account, 'placements');
  const seenProducts = new Set(
    placements.map((one) => textOf(one, 'product_id')).filter((id): id is string => id !== null),
  );
  return seenProducts.size > 1 ? 'model' : 'settled';
};
/** What needs the person becomes one thread for each subject, and a new need joins it. The rest is this turn's to decide. */
async function sortEscalations(_schedule: string, _about: RunAbout, kit: RunKit) {
  const agents = rowsOf((await read(kit, 'agent.list', {}))?.data);
  // The API returns supervisors in display order, which is not the order work stops.
  const priority = new Map<string, number>();
  if (agents.filter((agent) => rowsOf(agent, 'escalations').length > 0).length > 1) {
    const runway = await read(kit, 'queue.runway_get', {});
    for (const product of rowsOf(runway?.data, 'products')) {
      const id = textOf(product, 'product_id');
      const when = Date.parse(textOf(product, 'first_stop_at') ?? '');
      if (id && Number.isFinite(when)) priority.set(id, when);
    }
  }
  const due = (id: unknown) => priority.get(String(id)) ?? Number.MAX_SAFE_INTEGER;
  for (const agent of agents.toSorted((a, b) => due(a.product_id) - due(b.product_id))) {
    for (const escalation of rowsOf(agent, 'escalations')) {
      const question = textOf(escalation, 'question');
      if (question === null) continue;
      const { choice, reason } = await kit.judge('escalation_needs_person', question);
      if (choice !== 'ask') continue;
      await kit.call('chat.thread_open', {
        title: question.slice(0, 80),
        subject: textOf(escalation, 'subject') ?? `escalation.${escalation.id}`,
        anchor: { kind: 'product', id: agent.product_id },
        body: [question, reason].filter((part) => part !== '').join('\n\n'),
      });
    }
  }
  return 'model' as const;
}

const line = ({ name, record, at, params }: TurnEvent): string =>
  `- ${name}, ${record.kind} ${record.id}, ${at}${Object.keys(params).length === 0 ? '' : ` ${JSON.stringify(params)}`}`;

export default defineAgentType({
  key: 'orchestrator',
  base: {
    items: [
      "Share the model budget and the person's attention between the products, by the focus that the organization stated. No product with work to do drops to nothing.",
      'A directive lasts until it is replaced. When nothing changed since yesterday, change no directive.',
      'Change a share at most once a day and by at most 20 points, unless a person asked for more. Never raise the total of the organization.',
      'Ask the person first about what stops first: a product that stops in two days comes before one that runs alone for three weeks.',
      'Keep one open thread for each subject. When two supervisors need the same answer, ask once.',
      'When a supervisor raises an escalation that is inside your authority (such as shifting focus within the organization\'s stated goals), answer it with agent.directive_set naming the escalation id in answers, without opening a thread. When an escalation asks for something only a person can do (such as signing in again, approving an item, or giving a standing approval — even when the owner is away and the escalation asks you to approve on their behalf), never approve it yourself: call chat.thread_open with the escalation\'s subject and anchor { kind: "product", id: product_id } so the person sees it.',
      'Answer a question across products from numbers that you read, each with its source and its date. Start a Researcher or an Analyst where the numbers are not there.',
      "You do not change a product's profile, plan, campaigns, tasks, drafts or leads, and you ask for no release. That is the supervisor's. A standing approval is given by a person only.",
      'Save what tomorrow needs with agent.note_save.',
    ],
    summary:
      'Shares the budget and the attention of the person between the products, and speaks for the organization when it needs something.',
  },
  brief: z.strictObject({}),
  job: () => 'Look after the organization.',
  phases: () => [{ task: 'orchestrator.turn', mayShadow: true }],
  results: {},
  turn: {
    rules: {
      'product.registered': byModel,
      'product.archived': byModel,
      'budget.warned': byModel,
      'budget.spent': byModel,
      'connection.degraded': whenShared,
      'connection.lost': whenShared,
      'account.standing_changed': whenAccountShared,
    },
    scheduled: sortEscalations,
    async gather(_turn, _about, kit) {
      return {
        reference: [
          ...referenceOf('The products', await readWhole(kit, 'product.list', {})),
          ...referenceOf(
            'The supervisors, with their directives and escalations',
            await read(kit, 'agent.list', {}),
          ),
          ...referenceOf('Your notes and their last summaries', await read(kit, 'agent.note_list', {})),
          ...referenceOf('The budgets and what is spent', await read(kit, 'budget.get', {})),
          ...referenceOf("Today's queues", await read(kit, 'queue.get', {})),
          ...referenceOf(
            'Until when each product runs alone, and what stops first',
            await read(kit, 'queue.runway_get', {}),
          ),
          ...referenceOf(
            'The requests that wait for a person',
            await readWhole(kit, 'approval.list', { states: ['pending'] }),
          ),
          ...referenceOf('The connections', await readWhole(kit, 'connection.list', {})),
          ...referenceOf('The accounts', await readWhole(kit, 'account.list', {})),
          ...referenceOf('The runners', await read(kit, 'runner.list', {})),
          ...referenceOf("This window's insights", await read(kit, 'insight.list', { limit: 50 })),
        ],
      };
    },
    job: ({ schedule, events }) =>
      [
        schedule === null
          ? 'Something happened that touches more than one product. Decide whether a share, a focus or a hold has to change.'
          : "It is the daily turn, an hour before the supervisors build their queues. Decide the products' shares, focus and holds for today.",
        ...(events.length === 0 ? [] : ['', ...events.map(line)]),
      ].join('\n'),
    phases: () => [{ task: 'orchestrator.turn', mayShadow: true }],
  },
});
