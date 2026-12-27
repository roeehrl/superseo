/** The thread of the mockup: an agent asked for a price, was answered, and proposed a fact. */
import { buildDraft } from '../../../../packages/testing/src/builders/draft.ts';
import {
  buildAgent,
  buildAgentNote,
  buildChatMessage,
  buildChatThread,
  buildModelCall,
  buildRun,
  buildRunContent,
  buildRunStep,
} from '../../../../packages/testing/src/builders/knowledge_agents.ts';
import { buildAuditEntry } from '../../../../packages/testing/src/builders/mcp_events_platform.ts';
import { buildTask } from '../../../../packages/testing/src/builders/plans.ts';
import { buildFact, buildProduct } from '../../../../packages/testing/src/builders/product.ts';
import { codonic, days, type Fill, hours, type Platform, people } from '../support/index.ts';

const org_id = codonic.id;
/** The picture opens this thread: `screen-shot.sh Chats --at /chats/<id>`. */
export const openThread = 'c4a70000-0000-4000-8000-000000000001';
const owner_identity_id = people.dana.identityId;

/** One supervisor, the Orchestrator, a thread that an agent opened, and one that the person did. */
export async function someChats({ app }: Platform, key = 'mrfix', name = 'MrFix') {
  const { build } = app;
  const product = await buildProduct(build, { org_id, key, name });
  const found = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('agents').selectAll().where('org_id', '=', org_id).execute(),
  );
  const orchestrator =
    found.find(({ kind }) => kind === 'orchestrator') ??
    (await buildAgent(build, { org_id, kind: 'orchestrator' }));
  const supervisor =
    found.find(({ product_id }) => product_id === product.id) ??
    (await buildAgent(build, { org_id, product_id: product.id }));
  const { draft } = await buildDraft(build, {
    org_id,
    product_id: product.id,
  });
  const fact = await buildFact(build, {
    org_id,
    product_id: product.id,
    statement: 'Pricing is on request.',
    state: 'proposed',
  });
  const thread = await buildChatThread(build, {
    id: openThread,
    org_id,
    owner_identity_id,
    agent_type: 'supervisor',
    agent_id: supervisor.id,
    product_id: product.id,
    title: 'Is the price per seat public?',
    subject: 'price',
    anchor_kind: 'draft',
    anchor_id: draft.id,
    last_message_at: build.at(-hours(1)),
    created_at: build.at(-hours(2)),
  });
  const run = await buildRun(build, {
    org_id,
    product_id: product.id,
    agent_id: supervisor.id,
    agent_type: 'supervisor',
    trigger: 'person',
    trigger_detail: JSON.stringify({ thread_id: thread.id }) as never,
    state: 'done',
    started_at: build.at(-hours(1)),
    finished_at: new Date(build.at(-hours(1)).getTime() + 11_000),
  });
  const say = (values: Partial<Parameters<typeof buildChatMessage>[1]>) =>
    buildChatMessage(build, { org_id, thread_id: thread.id, owner_identity_id, ...values });
  await say({
    author: 'agent',
    agent_id: supervisor.id,
    created_at: build.at(-hours(2)),
    body: 'In two forum threads someone asks what MrFix costs for each seat. Your site has no pricing page, and the sales deck you uploaded gives a figure. I do not carry a number from a deck to a public place without asking you.\n\nSo the two drafts went on without the price. **Is the price per seat public?**',
  });
  await say({
    author: 'person',
    sent_by: people.dana.membershipId,
    run_id: run.id,
    created_at: new Date(build.at(-hours(1)).getTime() - 1000),
    body: 'No, it is not public. Say “pricing on request” and offer a short call. Never quote a number, not even a range.',
  });
  await say({
    author: 'agent',
    agent_id: supervisor.id,
    run_id: run.id,
    created_at: build.at(-hours(1)),
    body: 'Understood. The fact is a proposal: only you can confirm it. Nothing was sent.',
  });
  for (const [at, operation] of ['fact.list', 'fact.propose', 'draft.save'].entries()) {
    const step = await buildRunStep(build, {
      org_id,
      run_id: run.id,
      seq: at + 1,
      kind: 'tool_call',
      name: operation,
      operation,
      state: 'done',
    });
    await buildRunContent(build, {
      org_id,
      run_id: run.id,
      step_id: step.id,
      seq: at + 1,
      direction: 'output',
      kind: 'tool_output',
      content: { key: operation, answer: { status: 'ok', data: at === 0 ? { items: [] } : {} } },
    });
  }
  await buildModelCall(build, { org_id, run_id: run.id, product_id: product.id, cost_micros: 40_000 });
  for (const [operation, record_kind, record_id, record_name] of [
    ['fact.propose', 'fact', fact.id, fact.statement],
    ['draft.save', 'draft', draft.id, 'Reply in a drawing forum'],
  ] as const)
    await buildAuditEntry(build, {
      org_id,
      run_id: run.id,
      operation,
      effect: 'WRITE',
      outcome: 'ok',
      record_kind,
      record_id,
      record_name,
    });
  await buildAgentNote(build, {
    org_id,
    agent_id: supervisor.id,
    source: 'chat',
    source_thread_id: thread.id,
    body: 'The price per seat is not public. In public text say “pricing on request” and offer a short call.',
  });
  const week = await buildChatThread(build, {
    org_id,
    owner_identity_id,
    agent_type: 'orchestrator',
    agent_id: orchestrator.id,
    title: 'This week across the products',
    last_message_at: build.at(-days(3)),
  });
  await buildChatMessage(build, {
    org_id,
    thread_id: week.id,
    owner_identity_id,
    created_at: build.at(-days(3)),
    sent_by: people.dana.membershipId,
    body: 'What is the most important thing this week?',
  });
  await buildTask(build, {
    org_id,
    product_id: product.id,
    kind: 'measure.connect',
    engine: 'measure',
    title: 'Connect the search console',
    reason: 'Without it no ranking of your pages is read.',
    state: 'needs_person',
  });
  return { product, supervisor, orchestrator, thread, week, run, fact, draft };
}

const fill: Fill = async (platform) => {
  await someChats(platform);
};
export default fill;
