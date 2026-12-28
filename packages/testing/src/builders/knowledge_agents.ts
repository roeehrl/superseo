/**
 * Knowledge and learning, agents, runs and traces, and what a model costs: the tables of migration 0130.
 * Chapter 27 sections 14, 15 and 19, the states of chapter 21 sections 15, 20, 21 and 25.
 */
import { agentTypeKeys } from '@superseo/api-contract/manifest/agents';
import type {
  AgentDirectives,
  AgentNotes,
  Agents,
  AgentTypes,
  Budgets,
  ChatMessages,
  ChatThreads,
  EvalRuns,
  Evaluations,
  InstructionCases,
  Instructions,
  InstructionVersions,
  KnowledgeItems,
  KnowledgeSources,
  KnowledgeSupport,
  KnowledgeVersions,
  LearningProposals,
  ModelCalls,
  OrgKnowledgePrefs,
  OrgLessons,
  PlaybookVersions,
  RunContent,
  RunSteps,
  Runs,
} from '@superseo/db';
import type { Build, Given } from './build.ts';

const DAY_MS = 24 * 3_600_000;

/** A suite with no case yet, for a task of its own: a task has one suite. */
export const buildEvaluation = (build: Build, values: Given<Evaluations> = {}) =>
  build.row('evaluations', { task: `task-${build.next()}`, ...values });

/** A comparison that still runs. A test that reads it by task gives the task of its suite. */
export const buildEvalRun = (build: Build, values: Given<EvalRuns, 'evaluation_id'>) =>
  build.row('eval_runs', { task: `task-${build.next()}`, candidate: {}, ...values });

/** A live tactic. A retired one gets the moment and the reason. */
export const buildKnowledgeItem = (build: Build, values: Given<KnowledgeItems> = {}) =>
  build.row('knowledge_items', {
    kind: 'tactic',
    title: `Knowledge item ${build.next()}`,
    surface: 'search',
    evidence_strength: 'documented',
    confidence: 'high',
    ...(values.state === 'retired' ? { retired_at: build.at(), retired_reason: 'merged' } : {}),
    ...values,
  });

/**
 * A proposal to add knowledge that nobody has decided. With no `org_id` it is the platform's, from a scan.
 * With one it comes from a lesson, and is about the product where one is named.
 */
export function buildLearningProposal(build: Build, values: Given<LearningProposals> = {}) {
  const { org_id, product_id, state = 'proposed' } = values;
  const isDecided = state === 'approved' || state === 'rejected' || state === 'rolled_back';
  return build.row('learning_proposals', {
    kind: 'add',
    origin: org_id ? 'lesson' : 'scan',
    scope: org_id ? (product_id ? 'product' : 'organization') : 'platform',
    expires_at: build.at(90 * DAY_MS),
    ...(isDecided ? { decided_at: build.at() } : {}),
    ...(state === 'rejected' ? { decision_reason: 'The sources do not say this' } : {}),
    ...(state === 'rolled_back' ? { rolled_back_at: build.at() } : {}),
    ...values,
  });
}

/** A documented page that was read today. */
export const buildKnowledgeSource = (build: Build, values: Given<KnowledgeSources, 'item_id'>) =>
  build.row('knowledge_sources', {
    url: `https://sources.example/${build.next()}`,
    source_kind: 'documented',
    read_on: build.at().toISOString().slice(0, 10),
    ...values,
  });

/** One version of an item, with a number that no other row has. */
export const buildKnowledgeVersion = (build: Build, values: Given<KnowledgeVersions, 'item_id'>) =>
  build.row('knowledge_versions', { version: build.next(), ...values });

/** One more organization, unnamed, whose results support the item. */
export const buildKnowledgeSupport = (build: Build, values: Given<KnowledgeSupport, 'item_id'>) =>
  build.row('knowledge_support', {
    org_hash: Buffer.from(`organization-${build.next()}`),
    direction: 'supports',
    ...values,
  });

/** A pin for the whole organization. A veto gets its reason. */
export const buildOrgKnowledgePref = (build: Build, values: Given<OrgKnowledgePrefs, 'org_id' | 'item_id'>) =>
  build.row('org_knowledge_prefs', {
    kind: 'pin',
    ...(values.kind === 'veto' ? { reason: 'It does not fit us' } : {}),
    ...values,
  });

const typesMade = new WeakMap<Build, number>();

/**
 * A role, of which there is one row for each key. Each call without a key takes the next one of the
 * manifest, so a test that needs a certain role names it.
 */
export function buildAgentType(build: Build, values: Given<AgentTypes> = {}) {
  let { key } = values;
  if (key === undefined) {
    const made = typesMade.get(build) ?? 0;
    typesMade.set(build, made + 1);
    key = agentTypeKeys[made % agentTypeKeys.length] as string;
  }
  return build.row('agent_types', { name: key, ...values, key });
}

/**
 * With a product, its supervisor. Without one, an own subagent type, of which an organization has as many as
 * it likes. The orchestrator, of which it has one, is asked for by `kind`.
 */
export function buildAgent(build: Build, values: Given<Agents, 'org_id'>) {
  const { kind = values.product_id ? 'supervisor' : 'custom' } = values;
  return build.row('agents', {
    kind,
    agent_type: kind === 'custom' ? 'researcher' : kind,
    ...(kind === 'custom' ? { name: `Own type ${build.next()}` } : {}),
    ...(values.paused ? { paused_at: build.at() } : {}),
    ...values,
  });
}

/**
 * A layer with no version yet. The layer follows the record that is named: a campaign, a product, an own
 * subagent type, a product type, or else the organization. With nothing named it is the platform's. There is
 * one layer for each such subject.
 */
export function buildInstruction(build: Build, values: Given<Instructions> = {}) {
  const layer =
    values.layer ??
    (values.campaign_id
      ? 'campaign'
      : values.product_id
        ? 'product'
        : values.agent_id
          ? 'role'
          : values.product_type
            ? 'playbook'
            : values.org_id
              ? 'organization'
              : 'platform');
  return build.row('instructions', {
    layer,
    ...(layer === 'playbook' ? { product_type: 'store_app' } : {}),
    ...(layer === 'role' && !values.agent_id ? { agent_type: 'drafter' } : {}),
    ...values,
  });
}

/** A draft of a layer, with a number that no other row has. `org_id` is the layer's, null for the platform. */
export const buildInstructionVersion = (
  build: Build,
  values: Given<InstructionVersions, 'org_id' | 'instruction_id'>,
) =>
  build.row('instruction_versions', {
    version: build.next(),
    author_kind: values.org_id ? 'person' : 'platform_admin',
    ...(values.state === 'current' || values.state === 'superseded' ? { made_current_at: build.at() } : {}),
    ...values,
  });

export const buildInstructionCase = (build: Build, values: Given<InstructionCases, 'org_id'>) =>
  build.row('instruction_cases', {
    task: 'draft.write',
    name: `Case ${build.next()}`,
    inputs: {},
    expected: {},
    ...values,
  });

/** A draft of the store app playbook. A product type has one live version. */
export const buildPlaybookVersion = (build: Build, values: Given<PlaybookVersions> = {}) =>
  build.row('playbook_versions', {
    product_type: 'store_app',
    version: build.next(),
    ...(values.state === 'in_shadow' ? { shadow_ends_at: build.at(7 * DAY_MS) } : {}),
    ...(values.state === 'live' || values.state === 'retired' ? { promoted_at: build.at() } : {}),
    ...(values.state === 'retired' ? { retired_at: build.at() } : {}),
    ...values,
  });

/**
 * A proposed lesson that waits for a person, as one that rests on text from outside does. With a product it is
 * the product's, else the organization's.
 */
export function buildOrgLesson(build: Build, values: Given<OrgLessons, 'org_id'>) {
  const { state = 'proposed' } = values;
  return build.row('org_lessons', {
    statement: `Lesson ${build.next()}`,
    scope: values.product_id ? 'product' : 'organization',
    ...(state === 'proposed'
      ? { answer_by: build.at(7 * DAY_MS), default_action: 'wait', expires_at: build.at(28 * DAY_MS) }
      : {}),
    ...(state === 'applied' || state === 'rolled_back' ? { applied_at: build.at() } : {}),
    ...(state === 'rejected' ? { rejected_at: build.at(), rejected_reason: 'Not true for us' } : {}),
    ...(state === 'rolled_back' ? { rolled_back_at: build.at(), rolled_back_reason: 'It did not hold' } : {}),
    ...(state === 'expired' ? { expired_at: build.at() } : {}),
    ...values,
  });
}

/**
 * A queued run that an event started: the supervisor's where a product is named, else the Orchestrator's.
 * A later state gets the moments that the table asks of it.
 */
export function buildRun(build: Build, values: Given<Runs, 'org_id'>) {
  const { state = 'queued' } = values;
  const isFinished =
    state === 'done' || state === 'failed' || state === 'stopped_budget' || state === 'stopped';
  return build.row('runs', {
    agent_type: values.product_id ? 'supervisor' : 'orchestrator',
    trigger: 'event',
    budget_micros: 100_000,
    max_steps: 10,
    ...(state === 'queued' ? {} : { started_at: build.at() }),
    ...(state === 'running' ? { deadline_at: build.at(600_000) } : {}),
    ...(state === 'waiting' ? { wait_until: build.at(DAY_MS) } : {}),
    ...(isFinished ? { finished_at: build.at() } : {}),
    ...values,
  });
}

/** A hold, of which a product can have several. One budget share and one focus stand at a time. */
export const buildAgentDirective = (build: Build, values: Given<AgentDirectives, 'org_id' | 'product_id'>) =>
  build.row('agent_directives', { kind: 'hold', ...values });

/** A private conversation with the Orchestrator that its owner started. */
export const buildChatThread = (build: Build, values: Given<ChatThreads, 'org_id' | 'owner_identity_id'>) =>
  build.row('chat_threads', {
    agent_type: 'orchestrator',
    title: `Thread ${build.next()}`,
    ...(values.subject ? { opened_by_agent: true } : {}),
    ...values,
  });

/**
 * What the owner of a thread wrote. The owner and `is_shared` are the thread's, so a message of a shared
 * thread is given `is_shared: true`.
 */
export const buildChatMessage = (
  build: Build,
  values: Given<ChatMessages, 'org_id' | 'thread_id' | 'owner_identity_id'>,
) => build.row('chat_messages', { author: 'person', body: `Message ${build.next()}`, ...values });

/** The first version of a note of its own. A later version is given `note_id` and `version`. */
export const buildAgentNote = (build: Build, values: Given<AgentNotes, 'org_id' | 'agent_id'>) =>
  build.row('agent_notes', { body: `Note ${build.next()}`, ...values });

/** A model call that runs, or a wait where the state says so. Made at the time of the test's clock. */
export function buildRunStep(build: Build, values: Given<RunSteps, 'org_id' | 'run_id'>) {
  const { state = 'running' } = values;
  return build.row('run_steps', {
    seq: build.next(),
    kind: state === 'waiting' ? 'wait' : 'model_call',
    created_at: build.at(),
    ...(state === 'done' || state === 'failed' ? { finished_at: build.at() } : {}),
    ...values,
  });
}

/** The job that went into a run as a whole. A shadow answer gets the day it is removed. */
export const buildRunContent = (build: Build, values: Given<RunContent, 'org_id' | 'run_id'>) =>
  build.row('run_content', {
    direction: 'input',
    kind: 'job',
    seq: build.next(),
    content: {},
    ...(values.is_shadow ? { shadow_expires_at: build.at(7 * DAY_MS) } : {}),
    ...values,
  });

/** A call that answered, at the time of the test's clock. `org_id` null is the platform's own spending. */
export const buildModelCall = (build: Build, values: Given<ModelCalls, 'org_id'>) =>
  build.row('model_calls', {
    task: 'draft.write',
    provider: 'anthropic',
    model: 'sample-model',
    outcome: 'ok',
    input_tokens: 1000,
    output_tokens: 200,
    cost_micros: 5000,
    created_at: build.at(),
    ...values,
  });

/**
 * Six dollars for the subject that is named: a product, a campaign, an agent or a connection, else the
 * organization. By day, and a connection's by month. A subject has one budget for each period.
 */
export function buildBudget(build: Build, values: Given<Budgets, 'org_id'>) {
  const subject =
    values.subject ??
    (values.product_id
      ? 'product'
      : values.campaign_id
        ? 'campaign'
        : values.agent_id
          ? 'agent'
          : values.connection_id
            ? 'connection'
            : 'organization');
  return build.row('budgets', {
    subject,
    period: subject === 'connection' ? 'month' : 'day',
    amount_micros: 6_000_000,
    ...values,
  });
}
