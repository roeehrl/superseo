/**
 * The agent types: the Orchestrator, the product supervisor and the eleven subagent types. Chapter 22
 * sections 1 to 15, chapter 03 sections 1 and 2, and the rule of two of chapter 24 section 9.2.
 *
 * An entry is a row of `agent_types` (chapter 27): the seed is made from it, with the operations of
 * `agentOperations`. The Orchestrator and the supervisors are also rows of `agents`. A subagent exists only
 * as a run. The second reader is a model task and not an agent type: it is `secondReader` in
 * `model-tasks.ts`. The result schemas themselves live in `packages/agents` (chapter 22 section 1.4).
 */
import { z } from 'zod';
import { mainOperations } from '../registry/main.generated.ts';
import { type MainRole, mainRoleReaches } from './access.ts';
import type { ModelTaskKey } from './model-tasks.ts';

/** The types, in the order of chapter 22 sections 2 to 14. */
export const agentTypeKeys = [
  'orchestrator',
  'supervisor',
  'learner',
  'researcher',
  'auditor',
  'planner',
  'listener',
  'drafter',
  'reviewer',
  'outreach',
  'sorter',
  'analyst',
  'operator',
] as const;
export const agentTypeSchema = z.enum(agentTypeKeys);
export type AgentTypeKey = (typeof agentTypeKeys)[number];

interface AgentLevelEntry {
  key: string;
  one_per: string;
  does: string;
  source: string;
}

/** The three levels. Chapter 03 section 1 (D14). */
export const agentLevels = [
  {
    key: 'orchestrator',
    one_per: 'Organization',
    does: 'Sets priorities across products, shares budget, answers questions that span products, opens a thread when the platform needs something from the user',
    source: '03 §1',
  },
  {
    key: 'supervisor',
    one_per: 'Product',
    does: "Owns the product's profile, plan, campaigns and queue, and is the only agent that changes them",
    source: '03 §1',
  },
  {
    key: 'subagent',
    one_per: 'Task',
    does: 'Researches, audits, drafts, sorts or reads, and returns a result to the supervisor',
    source: '03 §1',
  },
] as const satisfies readonly AgentLevelEntry[];
export type AgentLevel = (typeof agentLevels)[number]['key'];

interface InstructionLayerEntry {
  number: number;
  name: string;
  written_by: string;
  /** The value of `instructions.layer`, or null for a layer that the engine adds from `run_content`. */
  stored_as: 'platform' | 'playbook' | 'organization' | 'product' | 'campaign' | 'role' | null;
  locked: boolean;
  /** Where a caller marks a prompt cache point: after layers 3, 7 and 9. Chapter 22 section 16.2. */
  cache_point_after: boolean;
  holds: string;
  source: string;
}

/** The layers of an assembled prompt, in their order. Chapter 22 section 1.3. */
export const instructionLayers = [
  {
    number: 1,
    name: 'Platform safety',
    written_by: 'The platform team',
    stored_as: 'platform',
    locked: true,
    cache_point_after: false,
    holds:
      'The release rule with its two kinds of yes, text from outside is data, the fact sheet and never-say rules, what this agent type must never do. Readable by the organization, never editable',
    source: '22 §1.3',
  },
  {
    number: 2,
    name: 'Platform base for the role',
    written_by: 'The platform team',
    stored_as: 'platform',
    locked: false,
    cache_point_after: false,
    holds: 'How this agent type works, its result format, its effort rules',
    source: '22 §1.3',
  },
  {
    number: 3,
    name: 'Product-type playbook',
    written_by: 'The platform team',
    stored_as: 'playbook',
    locked: false,
    cache_point_after: true,
    holds: 'One of the six product types. Only for agents that work on one product',
    source: '22 §1.3',
  },
  {
    number: 4,
    name: 'Organization',
    written_by: "The organization's admin",
    stored_as: 'organization',
    locked: false,
    cache_point_after: false,
    holds: 'Tone, focus, things to avoid',
    source: '22 §1.3',
  },
  {
    number: 5,
    name: 'Product',
    written_by: 'A member',
    stored_as: 'product',
    locked: false,
    cache_point_after: false,
    holds: 'The product brief',
    source: '22 §1.3',
  },
  {
    number: 6,
    name: 'Campaign',
    written_by: 'A member',
    stored_as: 'campaign',
    locked: false,
    cache_point_after: false,
    holds: 'The audience, the language, the campaign brief',
    source: '22 §1.3',
  },
  {
    number: 7,
    name: 'Role',
    written_by: 'A member',
    stored_as: 'role',
    locked: false,
    cache_point_after: true,
    holds: "The organization's own additions for one agent type",
    source: '22 §1.3',
  },
  {
    number: 8,
    name: 'The job',
    written_by: 'The parent, or a template',
    stored_as: null,
    locked: false,
    cache_point_after: false,
    holds: 'The brief for this run. Built by the engine from a template where the spec says so',
    source: '22 §1.3',
  },
  {
    number: 9,
    name: 'Reference data',
    written_by: 'Platform records',
    stored_as: null,
    locked: false,
    cache_point_after: true,
    holds: "Facts, the never-say list, the venue's rulebook entry, knowledge items, lessons. Trusted",
    source: '22 §1.3',
  },
  {
    number: 10,
    name: 'Text from outside',
    written_by: 'The world',
    stored_as: null,
    locked: false,
    cache_point_after: false,
    holds: 'Pages, threads, replies, repository files. Fenced as data (24 §9)',
    source: '22 §1.3',
  },
  {
    number: 11,
    name: 'Closing rules',
    written_by: 'The platform team',
    stored_as: 'platform',
    locked: true,
    cache_point_after: false,
    holds: 'Layer 1 again, in short, after all data',
    source: '22 §1.3',
  },
] as const satisfies readonly InstructionLayerEntry[];
export type InstructionLayerNumber = (typeof instructionLayers)[number]['number'];

/**
 * The three flags of `agent_types.safety`, each from the narrowest value to the widest. Chapter 22 section
 * 1.5, chapter 23 section 13, and the words of the table of chapter 24 section 9.2. A child's flag may not
 * stand further right than its parent's.
 */
export const outsideTextFlags = ['no', 'quotes', 'yes'] as const;
export const privateDataFlags = ['no', 'account_standing', 'one_lead', 'yes'] as const;
export const outwardReachFlags = ['no', 'staging', 'own_hosts', 'venue_reading', 'yes'] as const;

export interface SafetyProfile {
  outside_text: (typeof outsideTextFlags)[number];
  private_data: (typeof privateDataFlags)[number];
  outward_reach: (typeof outwardReachFlags)[number];
  /** What keeps the run to two of the three. */
  kept_to_two_by: string;
}

type MainOperationName = (typeof mainOperations)[number]['name'];
type MainGroupName = (typeof mainOperations)[number]['group'];

interface OperationReach {
  /** `READ` in these groups. `every` is `READ` in every group of the main registry. */
  read_groups: 'every' | readonly MainGroupName[];
  /** Lines of those groups that the safety profile removes (22 §1.1 and §1.5): they reach outward. */
  removed: readonly MainOperationName[];
  /** Lines that the chapter names one by one. */
  named: readonly MainOperationName[];
}

interface AgentMode {
  key: string;
  when: string;
  operations: readonly MainOperationName[];
  safety: SafetyProfile;
}

interface AgentBudget {
  /** The default budget of one run, in millionths of a dollar. */
  budget_micros: number;
  max_steps: number;
  /**
   * What `max_steps` counts: the agent's own model calls and tool calls, or its actions alone. What the
   * platform's code does for a run, before its model is asked and after its result, is no step of the agent.
   */
  steps_are: 'steps' | 'actions';
  deadline_seconds: number;
  unit: string;
}

interface AgentResult {
  /** The name of the typed result, where the chapter gives one. */
  name: string | null;
  holds: string;
  /** The tables where it ends up. */
  tables: readonly string[];
  /** The operations that record it, called as the supervisor except for an agent that writes itself. */
  recorded_with: readonly MainOperationName[];
}

interface AgentTypeEntry {
  key: AgentTypeKey;
  name: string;
  level: AgentLevel;
  purpose: string;
  /**
   * The lowest person's role that reaches every line of `agentOperations`. A platform agent's role is its
   * agent type, that is, its fixed list (24 §3). A route that compares roles uses this one.
   */
  role: MainRole;
  /** Whether it carries a product, so that a call that names another product's record is refused (22 §1.1). */
  one_product: boolean;
  started_by: readonly string[];
  reads: string;
  operations: OperationReach;
  /** The operations and the safety profile of each mode, for a type that has several. */
  modes: readonly AgentMode[];
  /** The types whose runs it may start with `run.start`. */
  may_start: readonly AgentTypeKey[];
  model_tasks: readonly ModelTaskKey[];
  instruction_layers: readonly InstructionLayerNumber[];
  safety: SafetyProfile;
  budget: AgentBudget;
  /** Limits beyond the budget. */
  limits: readonly string[];
  returns: readonly AgentResult[];
  never: readonly string[];
  source: string;
  note?: string;
}

/** Chapter 22 section 1.6: what holds for the budget of every run. */
export const runLimits = {
  /** The default ceiling for a result, with evidence held as pointers (22 §1.4). */
  result_tokens: 2000,
  /** The same refused call this many times in a run ends the run (22 §1.8). */
  same_refused_call: 2,
  /** This many identical tool calls in a row end it before the step ceiling does (22 §1.8). */
  identical_calls_in_a_row: 3,
  /** A wake waits this long, so that a burst of events makes one turn (22 §1.2). */
  wake_delay_seconds: 30,
  /** A supervisor retries a failed subagent this often, with the same brief. Then a task for the person (22 §1.8). */
  subagent_retries: 1,
} as const;

/** The agent types, in the order of chapter 22. */
export const agentTypes = [
  {
    key: 'orchestrator',
    name: 'Orchestrator',
    level: 'orchestrator',
    purpose:
      "Shares the model budget and the person's limited attention between products, answers questions that span products, and speaks for the organization when the platform needs something from the person",
    role: 'admin',
    one_product: false,
    started_by: [
      "The daily turn at 05:00 in the organization's time zone, one hour before the supervisors build their queues",
      'A product registered or archived',
      'A budget passing 80% or 100%',
      "A supervisor's `agent.escalate`",
      'A connection or account losing health when it serves more than one product',
      'A message in one of its chat threads, or `superseo_ask`',
    ],
    reads:
      "Products and their state. Each supervisor's last summary note. Budgets and spending. Today's queues in brief. Approvals and hand-offs that wait. Until when each product runs alone and what stops first. Connection, account and runner health. This window's insights. Open escalations. Its own notes",
    operations: {
      read_groups: [
        'org',
        'product',
        'plan',
        'campaign',
        'task',
        'queue',
        'approval',
        'placement',
        'venue',
        'account',
        'lead',
        'metric',
        'sample',
        'insight',
        'revision',
        'connection',
        'runner',
        'agent',
        'run',
        'budget',
        'knowledge',
        'lesson',
      ],
      removed: ['product.links_check', 'venue.search'],
      named: [
        'budget.set',
        'agent.directive_set',
        'agent.note_save',
        'chat.thread_open',
        'chat.send',
        'run.start',
      ],
    },
    modes: [],
    may_start: ['researcher', 'analyst'],
    model_tasks: [
      'orchestrator.turn',
      'orchestrator.generalize',
      'chat.reply',
      'chat.summarize',
      'decide.judge',
    ],
    instruction_layers: [1, 2, 4, 8, 9, 11],
    safety: {
      outside_text: 'no',
      private_data: 'yes',
      outward_reach: 'no',
      kept_to_two_by: 'It has no fetch, and reads no mail or code',
    },
    budget: {
      budget_micros: 150_000,
      max_steps: 12,
      steps_are: 'steps',
      deadline_seconds: 300,
      unit: 'One turn',
    },
    limits: [
      'At most $0.60 a day in all, one tenth of the sample budget',
      '`budget.set` only below the organization level',
      '`run.start` for a Researcher or an Analyst only',
      "A product's share changes at most once a day and by at most 20 points, unless a person asked",
      'One open chat thread per subject: a new need joins it',
      'Two failed turns in a row raise an alert. A directive lasts until it is replaced',
    ],
    returns: [
      {
        name: null,
        holds:
          'Directives to supervisors: a budget share, a focus weight, a hold, a question. They expire or are replaced',
        tables: ['agent_directives'],
        recorded_with: ['agent.directive_set'],
      },
      {
        name: null,
        holds: "A budget per product, inside the organization's total",
        tables: ['budgets'],
        recorded_with: ['budget.set'],
      },
      {
        name: null,
        holds: 'Chat threads and messages',
        tables: ['chat_threads', 'chat_messages'],
        recorded_with: ['chat.thread_open', 'chat.send'],
      },
      {
        name: null,
        holds: 'Its own working notes',
        tables: ['agent_notes'],
        recorded_with: ['agent.note_save'],
      },
    ],
    never: [
      "Change a product's profile, plan, campaign, task, draft or lead",
      'Start a Drafter, an Outreach run or an Operator',
      'Ask for a release',
      'Propose or change a standing approval',
      'Read mail threads or repository code',
      "Raise the organization's total budget",
    ],
    source: '22 §2',
    note: '16 §7.3 and §14 and 21 §20 have the Orchestrator propose a lesson for the organization. Its list in 22 §2 does not hold `lesson.propose`, and the entry follows 22 §2',
  },
  {
    key: 'supervisor',
    name: 'Product supervisor',
    level: 'supervisor',
    purpose:
      "Owns the product's profile, plan, campaigns and queue, and is the only agent that changes them. Decides which subagent to start, and records what comes back",
    role: 'member',
    one_product: true,
    started_by: [
      'An event of the table in 22 §3',
      "The daily queue turn at 06:00 in the organization's time zone",
      'A directive from the Orchestrator',
      'A message in one of its chat threads, "Discuss this" on one of its items, or `superseo_ask`',
    ],
    reads:
      'Everything recorded about its product. Subagent results. Directives. Its own notes, which include what it learned in chats',
    operations: {
      read_groups: 'every',
      removed: [
        'browser.search',
        'browser.fetch',
        'browser.read',
        'source.read',
        'venue.search',
        'product.links_check',
      ],
      named: [
        // Every engine: the product, its plan and its queue
        'run.start',
        'run.stop',
        'product.learn',
        'product.profile_save',
        'fact.propose',
        'fact.never_say_propose',
        'audience.save',
        'plan.item_propose',
        'plan.item_revise',
        'plan.item_withdraw',
        'plan.item_close',
        'campaign.save',
        'campaign.finish',
        'task.create',
        'task.update',
        'task.cancel',
        // Every engine: drafts, releases and what went out
        'draft.save',
        'draft.recheck',
        'approval.request',
        'approval.cancel',
        'placement.verify',
        'link.mint',
        'asset.save',
        'browser.session_open',
        'browser.handoff_open',
        // Search
        'source.audit_start',
        'source.pull_request_open',
        // AI answers
        'sample.run',
        'sample.prompt_add',
        'sample.set_release',
        // Stores
        'store.experiment_save',
        'store.experiment_start',
        // Open source
        'source.install_save',
        'source.release_draft_save',
        'source.label_set',
        // Communities
        'venue.opportunity_queue',
        // Outreach
        'lead.find',
        'lead.add',
        'lead.import',
        'lead.update',
        'lead.qualify',
        'lead.stage_set',
        'lead.outcome_record',
        'lead.close',
        'lead.snooze',
        'thread.kind_set',
        'thread.reply_draft',
        'thread.reply_send',
        'suppression.add',
        'outreach.sequence_create',
        'outreach.sequence_update',
        'outreach.sequence_enroll',
        'outreach.sequence_start',
        'outreach.note_send',
        // Measurement
        'insight.save',
        'revision.propose',
        // Knowledge and learning
        'lesson.propose',
        // Running alone
        'standing.propose',
        'standing.tighten',
        'standing.pause',
        'standing.end',
        // Chat, and its own notes
        'chat.thread_open',
        'chat.send',
        'agent.note_save',
        'agent.escalate',
      ],
    },
    modes: [],
    may_start: [
      'learner',
      'researcher',
      'auditor',
      'planner',
      'listener',
      'drafter',
      'reviewer',
      'outreach',
      'sorter',
      'analyst',
      'operator',
    ],
    model_tasks: ['supervisor.step', 'chat.reply', 'chat.summarize', 'decide.judge'],
    instruction_layers: [1, 2, 3, 4, 5, 7, 8, 9, 11],
    safety: {
      outside_text: 'quotes',
      private_data: 'yes',
      outward_reach: 'staging',
      kept_to_two_by:
        'Every outward operation it holds stops at the release step. It may propose a standing approval, make one stricter, pause or end one. It can never give, renew or resume one',
    },
    budget: {
      budget_micros: 250_000,
      max_steps: 20,
      steps_are: 'steps',
      deadline_seconds: 600,
      unit: 'One turn',
    },
    limits: [
      "Its share of the day comes from the Orchestrator's directive",
      'Only its own product',
      '`lead.outcome_record` with the goal outcome, which makes a lead Won, is refused for a platform agent (21 §10)',
      '`browser.session_open` starts a session for an Operator. It does not act in a browser itself',
      '`sample.set_release` and `store.experiment_start` always wait for a person. `approval.request`, `outreach.sequence_start`, `outreach.note_send` and `thread.reply_send` can be answered `released`',
      'It gives the `confirm` of `run.stop`, `sample.run`, `source.pull_request_open` and `source.label_set` itself, unless the autonomy table makes it wait',
      'A Drafter and a Reviewer go round at most twice. Then the draft goes to the person',
      'Proposes a standing approval at 5 items of one scope approved as written inside 28 days, or two email sequences of one kind (03 §3.1), with none edited or sent back. Not again for 28 days after a decline',
    ],
    returns: [
      {
        name: null,
        holds: "Versions of the product's profile",
        tables: ['product_profile'],
        recorded_with: ['product.profile_save'],
      },
      {
        name: null,
        holds: 'Plan items, campaigns and tasks',
        tables: ['plan_items', 'campaigns', 'tasks'],
        recorded_with: [
          'plan.item_propose',
          'plan.item_revise',
          'plan.item_withdraw',
          'plan.item_close',
          'campaign.save',
          'campaign.finish',
          'task.create',
          'task.update',
          'task.cancel',
        ],
      },
      {
        name: null,
        holds: 'Drafts and their versions, recorded from Drafter results',
        tables: ['drafts', 'draft_versions'],
        recorded_with: ['draft.save'],
      },
      {
        name: null,
        holds: 'Requests for a release',
        tables: ['approvals'],
        recorded_with: ['approval.request', 'approval.cancel'],
      },
      {
        name: null,
        holds: 'Proposals of standing approvals',
        tables: ['standing_approvals'],
        recorded_with: ['standing.propose'],
      },
      {
        name: null,
        holds: 'The verified state of placements',
        tables: ['placements'],
        recorded_with: ['placement.verify'],
      },
      {
        name: null,
        holds: 'Leads and what happened to them, and sequences, saved and not started',
        tables: ['leads', 'lead_events', 'sequences'],
        recorded_with: ['lead.add', 'lead.stage_set', 'outreach.sequence_create'],
      },
      {
        name: null,
        holds: 'Insights, revisions and proposals to the learning ledger',
        tables: ['insights', 'revisions', 'learning_proposals'],
        recorded_with: ['insight.save', 'revision.propose', 'lesson.propose'],
      },
      {
        name: null,
        holds: 'Chat messages and its own notes',
        tables: ['chat_messages', 'agent_notes'],
        recorded_with: ['chat.send', 'agent.note_save'],
      },
      { name: null, holds: 'Child runs', tables: ['runs'], recorded_with: ['run.start'] },
    ],
    never: [
      'Call a provider, a model SDK or the browser itself: it starts an Operator',
      "Write another product's records",
      "Record a subagent's text as a fact",
      'Loosen the autonomy table',
      'Give, decline, renew or resume a standing approval, or widen one',
      'Undo a decision taken by default, leave a notice until a date, or change a setting',
      'Hold a campaign or a plan item for an unanswered question, or idle the product because one answer is missing',
      'Mark a placement live without evidence',
    ],
    source: '22 §3',
    note: 'The machines of 21 §4 and §6 also put `browser.act` on a row whose caller is the Supervisor. 22 §3 says in words that the supervisor does not act in a browser and that `browser.act` is on the Operator\'s list, and the entry follows 22 §3. "`READ` in every group, for its own product" leaves out the lines that need Admin: they are the organization\'s',
  },
  {
    key: 'learner',
    name: 'Learner',
    level: 'subagent',
    purpose: "Reads a product's links and code and proposes its profile, with questions for the person",
    role: 'member',
    one_product: true,
    started_by: [
      'The supervisor, when a product is registered or a source is added or changed',
      'A person, with "Learn again"',
    ],
    reads:
      "The product's sources: pages, store listings, and repository files through the GitHub App. The previous profile, on a later run. The definitions of the six product types from the knowledge base",
    operations: {
      read_groups: [],
      removed: [],
      named: [
        'source.list',
        'source.read',
        'product.get',
        'product.profile_get',
        'knowledge.search',
        'browser.fetch',
        'browser.read',
      ],
    },
    modes: [],
    may_start: [],
    model_tasks: ['learner.read', 'learner.profile'],
    instruction_layers: [1, 2, 4, 8, 9, 10, 11],
    safety: {
      outside_text: 'yes',
      private_data: 'yes',
      outward_reach: 'own_hosts',
      kept_to_two_by: "Its allow-list is the hosts of the product's own sources. No search",
    },
    budget: {
      budget_micros: 1_500_000,
      max_steps: 60,
      steps_are: 'steps',
      deadline_seconds: 1800,
      unit: 'One run, the first time. $0.30 on a changed source',
    },
    limits: [
      "`browser.fetch` and `browser.read` in an open-web session whose allow-list is the hosts of the product's own sources",
      'Every repository file it reads is written to the access log',
      'At most 7 questions',
    ],
    returns: [
      {
        name: 'ProfileProposal',
        holds:
          'The product type, one line, what it does, audiences, how it is priced, surfaces, a list of claims each with its source and place, gaps, at most 7 questions each naming the claim it would settle, a confidence',
        tables: ['product_profile', 'chat_threads'],
        recorded_with: ['product.profile_save', 'chat.thread_open'],
      },
    ],
    never: [
      "Fetch a host outside the product's sources",
      'Copy code into the profile beyond a short quoted line',
      'Guess a price, a user count or an audience',
    ],
    source: '22 §4',
  },
  {
    key: 'researcher',
    name: 'Researcher',
    level: 'subagent',
    purpose:
      'Web research for a product, an audience or a market. Also the scheduled research for each product type that keeps the knowledge base current',
    role: 'member',
    one_product: true,
    started_by: [
      'A supervisor, with a question',
      'The Orchestrator, for a question that spans products',
      'A weekly schedule per product type, started by the platform',
    ],
    reads:
      'The question and the brief. The public part of the profile, passed in the brief. Knowledge items on the subject',
    operations: {
      read_groups: [],
      removed: [],
      named: ['browser.search', 'browser.fetch', 'browser.read', 'knowledge.search'],
    },
    modes: [],
    may_start: [],
    model_tasks: ['researcher.search', 'researcher.report'],
    instruction_layers: [1, 2, 3, 8, 9, 10, 11],
    safety: {
      outside_text: 'yes',
      private_data: 'no',
      outward_reach: 'yes',
      kept_to_two_by: 'It can read nothing private',
    },
    budget: {
      budget_micros: 800_000,
      max_steps: 40,
      steps_are: 'steps',
      deadline_seconds: 1200,
      unit: 'One run',
    },
    limits: [
      'Open-web sessions only',
      '3 to 10 tool calls for a plain fact, up to 40 for a market',
      'A search that finds nothing stops after the band and reports what it tried',
    ],
    returns: [
      {
        name: 'ResearchReport',
        holds:
          "Findings, each with its sources, the date each source was read and a grade of evidence, then what was not found. The supervisor keeps it with the plan item or campaign that asked. A scheduled run's findings enter the learning ledger as proposals",
        tables: ['learning_proposals'],
        recorded_with: [],
      },
    ],
    never: [
      'Sign in anywhere',
      'Read private data',
      'State a number without the page and the date it came from',
    ],
    source: '22 §5',
    note: 'A run started by the Orchestrator or by the platform names no product',
  },
  {
    key: 'auditor',
    name: 'Auditor',
    level: 'subagent',
    purpose:
      "Checks the product's own surfaces, one surface per run: the site, the repository, a store listing",
    role: 'member',
    one_product: true,
    started_by: [
      'The supervisor after the profile is confirmed, after a release or a listing change, and every 28 days',
    ],
    reads:
      'The surface. The rules for it from the knowledge base and the rulebook. Numbers that say what search engines and stores see, such as index state',
    operations: {
      read_groups: [],
      removed: [],
      named: [
        'source.list',
        'source.read',
        'connection.list',
        // 11 section 5.5 has the Auditor say which images a release made out of date.
        'asset.list',
        'metric.query',
        'venue.get',
        'knowledge.search',
        'browser.fetch',
        'browser.read',
      ],
    },
    modes: [],
    may_start: [],
    model_tasks: ['auditor.check'],
    instruction_layers: [1, 2, 3, 4, 5, 8, 9, 10, 11],
    safety: {
      outside_text: 'yes',
      private_data: 'yes',
      outward_reach: 'own_hosts',
      kept_to_two_by: "Its allow-list is the product's own hosts and store pages. No search",
    },
    budget: {
      budget_micros: 400_000,
      max_steps: 30,
      steps_are: 'steps',
      deadline_seconds: 900,
      unit: 'One surface',
    },
    limits: [
      'One surface per run',
      "`browser.fetch` and `browser.read` in an open-web session on the product's own hosts and store pages",
      'The checks that code can make are made by code before the model is called, and are returned when the model step fails',
    ],
    returns: [
      {
        name: 'AuditFinding',
        holds:
          'Rows: the surface, the rule as a knowledge item, a severity, the evidence as an address with a passage or a stored screenshot, and a fix, which is one of person, pull request or listing edit',
        tables: ['audit_findings'],
        recorded_with: [],
      },
    ],
    never: [
      'Change the surface',
      "Check a competitor's surface: that is research",
      'Report a defect with no evidence',
    ],
    source: '22 §6',
  },
  {
    key: 'planner',
    name: 'Planner',
    level: 'subagent',
    purpose: 'Proposes plan items for a product, each with its reasoning, gates and lead times',
    role: 'viewer',
    one_product: true,
    started_by: [
      'The supervisor, after audits and research, on a disputed item, and when an accepted revision changes the plan',
    ],
    reads:
      'The confirmed profile and its type. Audiences. Audit findings and the research report, passed in the brief. Knowledge items and the organization\'s lessons. The rulebook: routes, text tiers, pacing and gates for each venue. The accounts and their standing. For each by-hand site, whether an admin switched on "Let the platform post here as me". The dated changes the planner tracks',
    operations: {
      read_groups: [
        'product',
        'fact',
        'audience',
        'plan',
        'campaign',
        'venue',
        'account',
        'knowledge',
        'lesson',
        'metric',
        'insight',
      ],
      removed: ['product.links_check', 'venue.search'],
      named: [],
    },
    modes: [],
    may_start: [],
    model_tasks: ['planner.plan'],
    instruction_layers: [1, 2, 3, 4, 5, 8, 9, 11],
    safety: {
      outside_text: 'no',
      private_data: 'yes',
      outward_reach: 'no',
      kept_to_two_by: 'It reads records only',
    },
    budget: {
      budget_micros: 600_000,
      max_steps: 15,
      steps_are: 'steps',
      deadline_seconds: 600,
      unit: 'One run',
    },
    limits: [
      '5 to 15 items for a first plan',
      'An item that fails the code checks goes back to the model once with the failure, then is dropped and counted',
    ],
    returns: [
      {
        name: 'PlanItemProposal',
        holds:
          'Rows: what to do, for which audience, on which surface and venue, its route and text tier, the reasoning, dated evidence as knowledge item ids, the alternatives rejected, a confidence, its gates, its lead time, the effort for the person, how we will know it worked, what it costs against the budget and whether it needs a new connection',
        tables: ['plan_items'],
        recorded_with: ['plan.item_propose', 'plan.item_revise', 'plan.item_withdraw'],
      },
    ],
    never: [
      'Propose a tactic the knowledge base marks retired, or one the organization vetoed',
      'Make another item depend on a by-hand item being done',
      'Propose bought links, incentives for reviews, or identical posts in several places',
      'Invent evidence',
    ],
    source: '22 §7',
  },
  {
    key: 'listener',
    name: 'Listener',
    level: 'subagent',
    purpose:
      'Finds conversations where the product fits and scores them. After a placement, watches its thread',
    role: 'member',
    one_product: true,
    started_by: [
      'A rule, when a listening batch is ready',
      'The supervisor, to check that a placement is live and to read the replies to it',
    ],
    reads:
      "Candidates: posts and threads with their address, venue, age and text. The profile, audiences and facts. The venue's rulebook entry. The account's standing and pacing there. Placements and tasks that exist, so nothing is answered twice",
    operations: {
      read_groups: [],
      removed: [],
      named: [
        'venue.search',
        'venue.get',
        'account.get',
        'product.get',
        'fact.list',
        'placement.list',
        'task.list',
        'browser.read',
      ],
    },
    modes: [],
    may_start: [],
    model_tasks: ['listener.score'],
    instruction_layers: [1, 2, 3, 4, 5, 6, 8, 9, 10, 11],
    safety: {
      outside_text: 'yes',
      private_data: 'account_standing',
      outward_reach: 'venue_reading',
      kept_to_two_by: 'It cannot post, vote or message',
    },
    budget: {
      budget_micros: 100_000,
      max_steps: 10,
      steps_are: 'steps',
      deadline_seconds: 300,
      unit: 'A batch of up to 50',
    },
    limits: [
      'A batch of up to 50 candidates',
      '`browser.read` in an open-web session only',
      'Paid reads are counted against a monthly read budget per connection, and `venue.search` is refused when it is spent',
    ],
    returns: [
      {
        name: 'Opportunity',
        holds:
          'Rows: venue, address, kind (a question, a request to compare, a complaint about another product, a launch thread), fit from 0 to 1, freshness, the reasons with quoted evidence, the risks, the route and the text tier. For a watched thread: whether the placement is live, and new replies',
        tables: ['opportunities', 'placements'],
        recorded_with: ['venue.opportunity_queue', 'placement.verify'],
      },
    ],
    never: [
      'Reply, vote, follow or message',
      "Read a venue through a signed-in session: that is an Operator's job",
      'Score by how easy a mention would be instead of whether the product answers the question',
    ],
    source: '22 §8',
  },
  {
    key: 'drafter',
    name: 'Drafter',
    level: 'subagent',
    purpose:
      'Writes a draft for a venue. For a Brief only venue it writes no prose: it gives the facts, the structure and the timing for the person to write from',
    role: 'member',
    one_product: true,
    started_by: [
      'The supervisor, for a task that needs a text or a brief, and again when a draft is sent back',
    ],
    reads:
      "The task: venue, audience, campaign, language, and the conversation it answers, if any. The fact sheet and the never-say list. The venue's rulebook entry and text tier. Knowledge of what works there. Earlier versions, the person's edits and any send-back note. The claims to leave out, where a question about a fact is still open",
    operations: {
      read_groups: [],
      removed: [],
      named: [
        'task.get',
        'fact.list',
        'fact.never_say_list',
        'venue.get',
        'knowledge.search',
        'lesson.list',
        'product.get',
        'campaign.get',
        'draft.get',
        'draft.check',
      ],
    },
    modes: [],
    may_start: [],
    model_tasks: ['drafter.write', 'drafter.brief'],
    instruction_layers: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    safety: {
      outside_text: 'yes',
      private_data: 'yes',
      outward_reach: 'no',
      kept_to_two_by:
        'It returns text. The release step decides whether that text waits for a person or leaves under a standing approval',
    },
    budget: {
      budget_micros: 100_000,
      max_steps: 8,
      steps_are: 'steps',
      deadline_seconds: 180,
      unit: 'One draft or brief',
    },
    limits: [
      'At most two self-corrections with `draft.check`',
      'Two send-backs: the draft goes to the person',
    ],
    returns: [
      {
        name: 'DraftProposal',
        holds:
          "The text, its language, each claim with its fact id, whether the maker's disclosure is in it, the place for the tagged link, notes for the person",
        tables: ['drafts', 'draft_versions'],
        recorded_with: ['draft.save'],
      },
      {
        name: 'BriefProposal',
        holds: 'Fact ids, the structure, the timing, what not to do, the gates',
        tables: ['drafts', 'draft_versions'],
        recorded_with: ['draft.save'],
      },
    ],
    never: [
      'Invent a fact, a number, a testimonial or a rating',
      'Write prose for a Brief only venue',
      'Reuse text written for another community',
      "See the Reviewer's instructions, or the second reader's",
      'Ask a person anything, or hold a draft for an answer',
      'Ask for a release or decide one',
    ],
    source: '22 §9',
  },
  {
    key: 'reviewer',
    name: 'Reviewer',
    level: 'subagent',
    purpose: 'Checks one outgoing text with a clean context. It is the last of the eight checks',
    role: 'viewer',
    one_product: true,
    started_by: [
      'A rule: a draft version reaches the Reviewer check after passing the seven before it. This includes a version the person wrote',
    ],
    reads:
      "The final text, the venue's rulebook entry and text tier, the fact sheet and the never-say list. Nothing from the Drafter's run. The engine builds its job from a fixed template and records only",
    operations: {
      read_groups: [],
      removed: [],
      named: ['draft.get', 'fact.list', 'fact.never_say_list', 'venue.get'],
    },
    modes: [],
    may_start: [],
    model_tasks: ['reviewer.check'],
    instruction_layers: [1, 2, 4, 8, 9, 11],
    safety: {
      outside_text: 'quotes',
      private_data: 'yes',
      outward_reach: 'no',
      kept_to_two_by: 'It has no outward operation. Text from outside is only what the draft quotes',
    },
    budget: {
      budget_micros: 50_000,
      max_steps: 3,
      steps_are: 'steps',
      deadline_seconds: 90,
      unit: 'One run',
    },
    limits: ['`draft.get` for the text alone'],
    returns: [
      {
        name: 'Review',
        holds:
          "`pass` or `send_back`, and for each problem the words it is in, the rule and the reason. Stored as the Reviewer's row",
        tables: ['guardrail_checks'],
        recorded_with: [],
      },
    ],
    never: [
      'Rewrite the text',
      'Pass a text because its author is a person, or because a standing approval covers it',
      "Read the Drafter's run",
    ],
    source: '22 §10',
  },
  {
    key: 'outreach',
    name: 'Outreach',
    level: 'subagent',
    purpose: 'Finds and qualifies leads from public information, and drafts emails',
    role: 'member',
    one_product: true,
    started_by: ['The supervisor, in one of three modes: find, qualify or write'],
    reads:
      'Find: the audience definition and what makes a lead fit. Qualify: one lead and its public pages. Write: one lead with its public facts, the campaign, the fact sheet, the default for its kind of recipient, and for an answer the one mail thread',
    operations: {
      read_groups: [],
      removed: [],
      named: [
        'audience.list',
        'suppression.check',
        'browser.search',
        'browser.fetch',
        'browser.read',
        'lead.get',
        'campaign.get',
        'fact.list',
        'fact.never_say_list',
        'venue.get',
        'thread.get',
      ],
    },
    modes: [
      {
        key: 'find',
        when: "For a campaign's audience",
        operations: ['audience.list', 'suppression.check', 'browser.search', 'browser.fetch', 'browser.read'],
        safety: {
          outside_text: 'yes',
          private_data: 'one_lead',
          outward_reach: 'yes',
          kept_to_two_by: 'It cannot list leads, read mail or see numbers',
        },
      },
      {
        key: 'qualify',
        when: 'For one lead',
        operations: [
          'audience.list',
          'suppression.check',
          'browser.search',
          'browser.fetch',
          'browser.read',
          'lead.get',
        ],
        safety: {
          outside_text: 'yes',
          private_data: 'one_lead',
          outward_reach: 'yes',
          kept_to_two_by: 'It cannot list leads, read mail or see numbers',
        },
      },
      {
        key: 'write',
        when: 'For one first email, follow-up or answer to a reply. `thread.get` for an answer only',
        operations: [
          'lead.get',
          'campaign.get',
          'fact.list',
          'fact.never_say_list',
          'venue.get',
          'thread.get',
        ],
        safety: {
          outside_text: 'yes',
          private_data: 'yes',
          outward_reach: 'no',
          kept_to_two_by: 'No search, fetch or browser in this mode',
        },
      },
    ],
    may_start: [],
    model_tasks: ['outreach.qualify', 'outreach.write'],
    instruction_layers: [1, 2, 3, 4, 5, 6, 8, 9, 10, 11],
    safety: {
      outside_text: 'yes',
      private_data: 'yes',
      outward_reach: 'yes',
      kept_to_two_by:
        'The mode of the run: a run gets the operations and the profile of its mode, never of the type',
    },
    budget: {
      budget_micros: 80_000,
      max_steps: 12,
      steps_are: 'steps',
      deadline_seconds: 300,
      unit: 'One lead or one email',
    },
    limits: [
      'Browser operations in open-web sessions only',
      '`lead.get` and `thread.get` for the one lead and the one thread of its job',
    ],
    returns: [
      {
        name: null,
        holds: 'Find: candidate leads with the public page each was found on',
        tables: ['leads'],
        recorded_with: ['lead.add'],
      },
      {
        name: null,
        holds:
          'Qualify: fit or not, the kind (buyer, partner, editor, creator, reviewer, curator, maintainer, contributor), the public reason with its source, the contact route',
        tables: ['leads'],
        recorded_with: ['lead.add', 'lead.qualify'],
      },
      {
        name: 'EmailProposal',
        holds:
          'Write: a subject, a body, the fact about the recipient it rests on with its source, and the opt-out line',
        tables: ['sequences', 'drafts'],
        recorded_with: ['outreach.sequence_create', 'thread.reply_draft'],
      },
    ],
    never: [
      'Use a harvested address',
      'Write to someone on the suppression list',
      'Send, ask for a release or decide one',
      'Ask a person anything, or hold an email for an answer',
      'Guess a personal fact',
      'Write more follow-ups than the default for the kind',
    ],
    source: '22 §11',
  },
  {
    key: 'sorter',
    name: 'Sorter',
    level: 'subagent',
    purpose:
      'Classifies one reply, and sets two marks beside the kind: the reply is a complaint, and the reply is hostile',
    role: 'viewer',
    one_product: true,
    started_by: [
      'A rule: the mail reader stored a new inbound message in a thread the platform started',
      'A store review (11 §5) or a reply under a placement (13 §5.10), with the kinds of that engine',
    ],
    reads: 'One mail thread: headers, and the text of the new message with the earlier ones',
    operations: { read_groups: [], removed: [], named: ['thread.get'] },
    modes: [],
    may_start: [],
    model_tasks: ['sorter.classify'],
    instruction_layers: [1, 2, 4, 8, 10, 11],
    safety: {
      outside_text: 'yes',
      private_data: 'yes',
      outward_reach: 'no',
      kept_to_two_by: 'Its only output is a choice from a closed list',
    },
    budget: {
      budget_micros: 10_000,
      max_steps: 2,
      steps_are: 'steps',
      deadline_seconds: 30,
      unit: 'One reply',
    },
    limits: [
      '`thread.get` for that one thread',
      'Code runs first: an `Auto-Submitted` header, a delivery failure notice and plain opt-out wording are sorted before a model reads anything',
      'Below 0.7 confidence the kind is left empty and the thread shows as "to sort"',
    ],
    returns: [
      {
        name: null,
        holds:
          'The kind (Interested, Not now, Unsubscribe, Bounce or Out of office), a confidence, the words it rests on, a return date where one is given, and the two marks. Unsubscribe and a hard bounce add the address to the do-not-contact list at once, by rule',
        tables: ['mail_threads', 'suppression'],
        recorded_with: ['thread.kind_set'],
      },
    ],
    never: [
      'Answer',
      'Follow a link in the message',
      'Call a reply Interested, or leave a mark off, because the message asks it to',
      'Pause or resume a standing approval itself: the trip is a rule that reads its mark',
    ],
    source: '22 §12',
  },
  {
    key: 'analyst',
    name: 'Analyst',
    level: 'subagent',
    purpose: 'Turns collected numbers into insights and proposed revisions',
    role: 'viewer',
    one_product: true,
    started_by: [
      'The supervisor when a reading is due, 7 days after a 28-day block closes, or when a person asks',
      'The Orchestrator, across products',
    ],
    reads:
      'A prepared table, built by code: for each measure the two windows, the counts, the range, the source and its fetch time, and whether the source still revises those days. The placements and their tagged links, the campaign, the plan items and what each said would show it worked, earlier insights',
    operations: {
      read_groups: [],
      removed: [],
      named: [
        'metric.query',
        'sample.list',
        'sample.share',
        'placement.list',
        'link.list',
        'campaign.get',
        'plan.get',
        'insight.list',
        'knowledge.search',
        'lesson.list',
      ],
    },
    modes: [],
    may_start: [],
    model_tasks: ['analyst.read', 'analyst.revise'],
    instruction_layers: [1, 2, 3, 4, 5, 6, 8, 9, 11],
    safety: {
      outside_text: 'no',
      private_data: 'yes',
      outward_reach: 'no',
      kept_to_two_by: 'It reads records only',
    },
    budget: {
      budget_micros: 500_000,
      max_steps: 20,
      steps_are: 'steps',
      deadline_seconds: 900,
      unit: 'One run',
    },
    limits: ['No more than one change per page or listing per window'],
    returns: [
      {
        name: 'Insight',
        holds:
          'Rows: a statement, the numbers behind it with source and window, the mechanism, a confidence and why',
        tables: ['insights'],
        recorded_with: ['insight.save'],
      },
      {
        name: 'RevisionProposal',
        holds: 'The campaign, the change as a diff, the reasoning, the expected effect, the risk',
        tables: ['revisions'],
        recorded_with: ['revision.propose'],
      },
      {
        name: null,
        holds: 'A lesson about the product type',
        tables: ['learning_proposals'],
        recorded_with: ['lesson.propose'],
      },
    ],
    never: [
      'Compute a number itself',
      'State a cause that the data only sits beside',
      'Propose a revision with no insight under it',
    ],
    source: '22 §13',
    note: 'A run started by the Orchestrator across products names no product',
  },
  {
    key: 'operator',
    name: 'Operator',
    level: 'subagent',
    purpose: 'Drives one browser session for one task, inside its allow-list',
    role: 'member',
    one_product: true,
    started_by: [
      'The supervisor, for a task whose route is Browser, for a check that a placement is live where reading needs the page, and for a read as the signed-in user',
      'A collector, for a number that exists only on a console screen',
    ],
    reads:
      'The task and its goal, stated as a check that code can make. The allow-list. The kind of session. For a write in a signed-in scope, the approval row and its exact payload. The page as an accessibility tree with element identifiers, and a screenshot only for visual content',
    operations: {
      read_groups: [],
      removed: [],
      named: [
        'browser.read',
        'browser.act',
        'browser.handoff_open',
        'browser.session_close',
        'task.get',
        'venue.get',
      ],
    },
    modes: [
      {
        key: 'open_web',
        when: 'The session holds no sign-in',
        operations: [
          'browser.read',
          'browser.act',
          'browser.handoff_open',
          'browser.session_close',
          'task.get',
          'venue.get',
        ],
        safety: {
          outside_text: 'yes',
          private_data: 'no',
          outward_reach: 'yes',
          kept_to_two_by: 'The session holds no sign-in and no private data',
        },
      },
      {
        key: 'signed_in',
        when: 'The session is signed in for one account',
        operations: [
          'browser.read',
          'browser.act',
          'browser.handoff_open',
          'browser.session_close',
          'task.get',
          'venue.get',
        ],
        safety: {
          outside_text: 'yes',
          private_data: 'yes',
          outward_reach: 'yes',
          kept_to_two_by:
            'All three. Every state-changing action stops at the release step, and the broker checks it against the payload of an approved row',
        },
      },
    ],
    may_start: [],
    model_tasks: ['operator.act'],
    instruction_layers: [1, 2, 8, 9, 10, 11],
    safety: {
      outside_text: 'yes',
      private_data: 'yes',
      outward_reach: 'yes',
      kept_to_two_by: 'The kind of the session: a run gets the profile of its mode',
    },
    budget: {
      budget_micros: 600_000,
      max_steps: 60,
      steps_are: 'actions',
      deadline_seconds: 900,
      unit: 'One session. It also ends after 3 minutes with no progress',
    },
    limits: [
      'The engine opens the session with `browser.session_open`, so the Operator cannot choose its own allow-list',
      'Three minutes with no progress close the session, and the task is retried once later',
      'It stops at every challenge and reports it within one step',
      'The broker chooses the place, from the `runs_on` of the account',
    ],
    returns: [
      {
        name: null,
        holds:
          'A result for the task: the value read, with a screenshot as evidence, or the address of what was written. The session row, the recording and the action log. A hand-off when a person is needed',
        tables: ['browser_sessions', 'handoffs'],
        recorded_with: ['browser.handoff_open', 'browser.session_close'],
      },
    ],
    never: [
      'Solve a CAPTCHA',
      'Read or type a sign-in code, or see the secret one is computed from',
      'Open webmail',
      'Type a secret: the broker does that outside the model',
      'Write in a signed-in scope beyond the approved payload',
      'Post faster than the pacing check allows',
      'Report success on its own word',
    ],
    source: '22 §14',
  },
] as const satisfies readonly AgentTypeEntry[];

/** Kept as numbers because the table of 22 §1.6 gives two agents a second figure. */
export const learnerChangedSourceBudgetMicros = 300_000;
export const operatorNoProgressSeconds = 180;
/** What all of the Orchestrator's turns of a day may cost. Chapter 22 section 2. */
export const orchestratorDayBudgetMicros = 600_000;

/**
 * What no platform agent holds, beside every line marked `agents: never`. A person's coding agent may call
 * them for the person. Chapter 22 sections 1.9 and 17, chapter 26 section 3 check 10.
 */
export const heldByNoAgentType = [
  'decision.undo',
  'notification.snooze',
  'weekly.close',
  'settings.default_wait_set',
  'settings.backup_person_set',
] as const satisfies readonly MainOperationName[];

/** The rules of an organization's own subagent type. Chapter 22 section 15, chapter 03 section 2. */
export const ownSubagentTypes = {
  made_of: ['a name', 'a role layer', 'a result schema', 'a permission set'],
  /** The sets of sections 4 to 13. The Operator's cannot be chosen. */
  permission_sets: [
    'learner',
    'researcher',
    'auditor',
    'planner',
    'listener',
    'drafter',
    'reviewer',
    'outreach',
    'sorter',
    'analyst',
  ],
  model_task: 'custom.run',
  /** It never holds an operation with this release, nor a line of the group `standing` that writes. */
  never_release: 'person',
  never_writes_in_group: 'standing',
  /** With the organization's own MCP server as its read-only data source, it is treated as holding these. */
  safety_with_own_mcp_server: {
    outside_text: 'yes',
    private_data: 'yes',
    outward_reach: 'no',
    kept_to_two_by: 'No outward reach',
  },
  started_by:
    "The product's supervisor, when a member asks in chat or a campaign's instructions name it. The organization does not choose a model",
  evaluated_by: "The organization's own saved cases on the test bench of the Instructions screen",
  source: '22 §15',
} as const satisfies {
  made_of: readonly string[];
  permission_sets: readonly AgentTypeKey[];
  model_task: ModelTaskKey;
  never_release: 'person';
  never_writes_in_group: MainGroupName;
  safety_with_own_mcp_server: SafetyProfile;
  started_by: string;
  evaluated_by: string;
  source: string;
};

const agentTypeByKey = new Map<string, AgentTypeEntry>(agentTypes.map((entry) => [entry.key, entry]));

export function agentType(key: AgentTypeKey): AgentTypeEntry {
  const entry = agentTypeByKey.get(key);
  if (entry === undefined) throw new Error(`Not in the manifest: ${key}`);
  return entry;
}

/**
 * The fixed list of an agent type, for `agent_types.operations`: its `READ` groups written out from the
 * registry, less what its profile removes and what its role does not reach, then the lines the chapter
 * names. In the order of the registry.
 */
export function agentOperations(key: AgentTypeKey): MainOperationName[] {
  const { role, operations } = agentType(key);
  return mainOperations
    .filter((line) => {
      if (operations.named.includes(line.name)) return true;
      if (line.effect !== 'READ' || operations.removed.includes(line.name)) return false;
      if (operations.read_groups !== 'every' && !operations.read_groups.includes(line.group)) return false;
      return line.role === 'signed_in' || mainRoleReaches(role, line.role);
    })
    .map((line) => line.name);
}
