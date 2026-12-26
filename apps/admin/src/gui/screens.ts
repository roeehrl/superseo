/**
 * The screen list of the admin app. Chapter 01 section 11, with chapter 18b sections 1.2, 4.2 and 5.
 *
 * A screen's name is its mockup name, which is what an agent gives to `superseo_gui_show` (18a section 4).
 * View state is in the address: a parameter that a screen does not declare is dropped, and a wrong value
 * opens the default and says so (18a section 4). The command box, "show the call" and the agent bar are
 * states of every screen and have no address (18b sections 4.5 to 4.7).
 *
 * The operations of a screen are the lines of the admin registry whose screen column names it, together
 * with those that chapter 18b section 5 feeds it with.
 */
import type { AdminRole } from '@superseo/api-contract/manifest/access';
import type { AdminOperationName } from '@superseo/api-contract/registry';
import { z } from 'zod';

/** Where the admin app and its API answer, on the owner's private network only (18b section 5.0, D56). */
export const adminHosts = {
  app: 'admin.superseo.codonic.dev',
  'admin-api': 'admin-api.superseo.codonic.dev',
} as const;

/** The three groups of the menu, in order. Chapter 18b section 5. */
export const adminMenuGroups = [
  { key: 'platform', title: 'Platform', entries: ['Operations', 'Customers', 'Abuse', 'Support'] },
  {
    key: 'intelligence',
    title: 'Intelligence',
    entries: ['AI', 'Instructions and playbooks', 'Knowledge review', 'Rulebook'],
  },
  { key: 'plumbing', title: 'Plumbing', entries: ['Connectors', 'Runners', 'Records'] },
] as const;

export type AdminMenuGroup = (typeof adminMenuGroups)[number]['key'];

export interface AdminScreenParam {
  readonly name: string;
  readonly in: 'path' | 'query';
  /** `id` is a record's id, `number` a version number. */
  readonly type: 'enum' | 'id' | 'text' | 'number';
  /** The allowed values of an `enum`. */
  readonly values?: readonly string[];
  /** What a missing or a wrong value opens. */
  readonly default?: string;
  readonly about?: string;
  readonly note?: string;
}

export interface AdminScreenEntry {
  readonly name: string;
  readonly title: string;
  readonly path: string;
  /** The address of the list with one record open. */
  readonly recordPath?: string;
  readonly sentence: string;
  readonly params: readonly AdminScreenParam[];
  /** The lowest role that may open it. Null for the page that is opened with no session. */
  readonly lowestRole: AdminRole | null;
  readonly mockup: string | null;
  /** Its place in the menu. Null for a bare page. */
  readonly nav: { readonly group: AdminMenuGroup; readonly entry: string; readonly tab?: string } | null;
  /** `admin-api` for a page the API serves itself, which is not in the app's route tree. */
  readonly servedBy: 'app' | 'admin-api';
  /** The sign-in and approval pages never register a view (01 section 11). */
  readonly registersView: boolean;
  readonly operations: readonly AdminOperationName[];
  /** The test ids an agent may anchor a mark to. */
  readonly marks: readonly string[];
  /** What the agent bar adds after "is showing you". */
  readonly barWords: string | null;
  /** What holds a `show` on this screen. */
  readonly heldWhile: readonly string[];
  readonly opens: readonly string[];
  /** Chapter and section. */
  readonly source: string;
  readonly note?: string;
}

/** The thirteen screens of chapter 18b section 5, in its order, then the sign-in and approval pages. */
export const adminScreens = [
  {
    name: 'AdminOperations',
    title: 'Operations',
    path: '/operations',
    sentence:
      'See that the queues drain and that notices reach people, find the jobs that failed, and stop things.',
    params: [
      {
        name: 'range',
        in: 'query',
        type: 'enum',
        values: ['1h', '24h', '7d'],
        default: '24h',
        note: 'The chapter gives no values for `range` ("a short span of hours or days", 18b §1.2). The spans are the ones the mockup draws, written as 18a §4 writes `window`.',
      },
      { name: 'queue', in: 'query', type: 'text', about: 'The name of a queue' },
      {
        name: 'state',
        in: 'query',
        type: 'enum',
        values: ['all', 'failed', 'retrying'],
        default: 'all',
        note: 'The chapter names no values. These are the filters the mockup draws over the jobs.',
      },
      { name: 'org', in: 'query', type: 'id', about: 'An organization' },
    ],
    lowestRole: 'support',
    mockup: 'mockups/screens/admin/AdminOperations.html',
    nav: { group: 'platform', entry: 'Operations' },
    servedBy: 'app',
    registersView: true,
    operations: [
      'job.stats',
      'job.list',
      'job.get',
      'kill.list',
      'worker.list',
      'job.schedule_list',
      'job.retry',
      'job.ack',
      'job.cancel',
      'job.schedule_set',
      'kill.outbound',
      'kill.org_agents',
      'kill.browser',
    ],
    marks: ['queue-<name>', 'job-<id>', 'notice-<id>', 'switch-<name>'],
    barWords: 'the queues',
    heldWhile: ['A confirm dialog is open'],
    opens: ['AdminCustomers', 'AdminRecords', 'AdminAbuse'],
    source: '18b §5.1',
  },
  {
    name: 'AdminCustomers',
    title: 'Customers',
    path: '/customers',
    recordPath: '/customers/:org',
    sentence:
      "See each organization as the platform may see it, and set its plan, its limits, its switches and how much of the platform's own material it sees.",
    params: [
      { name: 'org', in: 'path', type: 'id', about: 'The chosen organization' },
      { name: 'plan', in: 'query', type: 'text', about: 'Filters the list by plan' },
      {
        name: 'state',
        in: 'query',
        type: 'text',
        about: 'Filters the list by the state of the organization',
        note: 'The design gives an organization no closed list of states.',
      },
    ],
    lowestRole: 'support',
    mockup: 'mockups/screens/admin/AdminCustomers.html',
    nav: { group: 'platform', entry: 'Customers' },
    servedBy: 'app',
    registersView: true,
    operations: [
      'customer.list',
      'customer.get',
      'level.get',
      'plan.list',
      'switch.list',
      'audit.list',
      'approval.list',
      'approval.get',
      'customer.invite',
      'customer.note_add',
      'plan.assign',
      'plan.save',
      'plan.limit_set',
      'switch.set',
      'level.set',
      'level.override_set',
      'level.default_set',
      'customer.delete',
      'approval.approve',
      'approval.reject',
    ],
    marks: ['org-<id>', 'limit-<name>', 'switch-<name>', 'level-<subject>', 'request-<id>'],
    barWords: 'a customer',
    heldWhile: ['A confirm dialog is open', 'A note is being typed'],
    opens: ['AdminSupport', 'AdminAbuse', 'AdminRecords'],
    source: '18b §5.2',
  },
  {
    name: 'AdminAbuse',
    title: 'Abuse',
    path: '/abuse',
    sentence:
      "See each organization's sending against the platform's limits, read the flags, and stop one mailbox, stop an organization's sending, or suspend an organization.",
    params: [
      {
        name: 'range',
        in: 'query',
        type: 'enum',
        values: ['7d', '28d', '90d'],
        default: '28d',
        note: 'The chapter gives no values for `range` ("a short span of hours or days", 18b §1.2). The spans are the ones the mockup draws, written as 18a §4 writes `window`.',
      },
      { name: 'org', in: 'query', type: 'id', about: 'An organization' },
      { name: 'flag', in: 'query', type: 'id', about: 'The open flag' },
    ],
    lowestRole: 'support',
    mockup: 'mockups/screens/admin/AdminAbuse.html',
    nav: { group: 'platform', entry: 'Abuse' },
    servedBy: 'app',
    registersView: true,
    operations: [
      'abuse.list',
      'abuse.get',
      'abuse.notice_list',
      'abuse.flag_resolve',
      'abuse.mailbox_suspend',
      'abuse.mailbox_resume',
      'abuse.sending_suspend',
      'abuse.sending_resume',
      'abuse.suspend',
      'abuse.unsuspend',
      'abuse.limit_set',
    ],
    marks: ['flag-<id>', 'line-<name>', 'mailbox-<label>'],
    barWords: 'a flag',
    heldWhile: ['A confirm dialog is open'],
    opens: ['AdminSupport', 'AdminCustomers', 'AdminRecords'],
    source: '18b §5.3',
  },
  {
    name: 'AdminSupport',
    title: 'Support: view as',
    path: '/support',
    sentence:
      'Start, watch and end a "view as" session in one organization, and see every past session with its reason.',
    params: [
      { name: 'session', in: 'query', type: 'id', about: 'A support session' },
      {
        name: 'filter',
        in: 'query',
        type: 'enum',
        values: ['all', 'read_only', 'with_writes'],
        default: 'all',
        note: 'The values are the filters the mockup draws over the history.',
      },
    ],
    lowestRole: 'admin',
    mockup: 'mockups/screens/admin/AdminSupport.html',
    nav: { group: 'platform', entry: 'Support' },
    servedBy: 'app',
    registersView: true,
    operations: [
      'support.view_as_list',
      'customer.list',
      'staff.list',
      'support.view_as_start',
      'support.view_as_write_enable',
      'support.view_as_end',
    ],
    marks: ['session-<id>', 'rules'],
    barWords: 'support sessions',
    heldWhile: ['The reason is being typed'],
    opens: ['AdminRecords'],
    source: '18b §5.4',
    note: 'Admin reads the history. Only the platform Owner starts, widens or ends a session. `staff.list` alone may be called by Support. The catalog also shows the results of `staff.invite`, `staff.role_set` and `staff.remove` here, and no control is drawn for them: they are in `adminOperationsWithoutScreen`.',
  },
  {
    name: 'AdminRecords',
    title: 'Records',
    path: '/records',
    sentence:
      'Read what was changed on the platform, by whom and through what: the audit log, agent logins and their calls, "view as" sessions and releases.',
    params: [
      {
        name: 'part',
        in: 'query',
        type: 'enum',
        values: ['audit', 'logins', 'requests', 'viewas', 'releases'],
        default: 'audit',
      },
      {
        name: 'range',
        in: 'query',
        type: 'enum',
        values: ['24h', '7d', '28d', 'all'],
        default: '28d',
        note: 'The chapter gives no values for `range` ("a short span of hours or days", 18b §1.2). The spans are the ones the mockup draws, written as 18a §4 writes `window`.',
      },
      { name: 'q', in: 'query', type: 'text', about: 'Words to search for' },
      {
        name: 'effect',
        in: 'query',
        type: 'enum',
        values: ['all', 'WRITE', 'DANGER'],
        default: 'all',
        note: 'The values are the filters the mockup draws.',
      },
      { name: 'group', in: 'query', type: 'text', about: 'A group of the registry' },
      { name: 'org', in: 'query', type: 'id', about: 'An organization' },
      { name: 'by', in: 'query', type: 'text', about: 'Who did it' },
      {
        name: 'server',
        in: 'query',
        type: 'enum',
        values: ['all', 'main', 'admin'],
        default: 'all',
        note: 'The values are the filters the mockup draws ("Both servers", "Main", "Admin").',
      },
    ],
    lowestRole: 'support',
    mockup: 'mockups/screens/admin/AdminRecords.html',
    nav: { group: 'plumbing', entry: 'Records' },
    servedBy: 'app',
    registersView: true,
    operations: [
      'audit.list',
      'audit.login_list',
      'mcp.login_list',
      'approval.list',
      'audit.call_list',
      'audit.security_list',
      'support.view_as_list',
      'release.list',
      'release.get',
      'switch.history',
      'audit.export',
      'mcp.login_end',
      'release.record',
    ],
    marks: ['row-<id>', 'login-<id>', 'release-<id>'],
    barWords: 'the records',
    heldWhile: ['A dialog is open'],
    opens: ['AdminSupport', 'AdminCustomers'],
    source: '18b §5.5',
    note: 'Security events and the export need Admin. `release.record` is called by the deploy tool and has no button.',
  },
  {
    name: 'AdminRunners',
    title: 'Runners',
    path: '/runners',
    sentence:
      "See that customers' runners are alive and which release each runs, and publish runner releases.",
    params: [
      { name: 'runner', in: 'query', type: 'id', about: 'The chosen runner' },
      {
        name: 'range',
        in: 'query',
        type: 'enum',
        values: ['24h', '7d', '28d'],
        default: '7d',
        note: 'The chapter gives no values for `range` ("a short span of hours or days", 18b §1.2). The spans are the ones the mockup draws, written as 18a §4 writes `window`.',
      },
    ],
    lowestRole: 'support',
    mockup: 'mockups/screens/admin/AdminRunners.html',
    nav: { group: 'plumbing', entry: 'Runners' },
    servedBy: 'app',
    registersView: true,
    operations: [
      'runner.list',
      'runner.get',
      'release.list',
      'runner.policy_get',
      'runner.channel_set',
      'runner.refuse',
      'release.runner_publish',
      'release.runner_withdraw',
      'runner.policy_set',
    ],
    marks: ['runner-<id>', 'release-<id>'],
    barWords: 'the runners',
    heldWhile: ['A confirm dialog is open'],
    opens: ['AdminCustomers', 'AdminRecords'],
    source: '18b §5.6',
  },
  {
    name: 'AdminConnectors',
    title: 'Connectors',
    path: '/connectors',
    sentence:
      'See what the platform itself holds at each provider, how much of each quota is used, and the changes providers have announced.',
    params: [{ name: 'connector', in: 'query', type: 'id', about: 'The chosen connector' }],
    lowestRole: 'support',
    mockup: 'mockups/screens/admin/AdminConnectors.html',
    nav: { group: 'plumbing', entry: 'Connectors' },
    servedBy: 'app',
    registersView: true,
    operations: [
      'connector.list',
      'connector.get',
      'connector.check',
      'connector.key_set',
      'connector.quota_set',
      'connector.disable',
      'connector.enable',
    ],
    marks: ['connector-<id>', 'change-<id>'],
    barWords: 'a connector',
    heldWhile: ['A key is being typed'],
    opens: ['AdminOperations', 'AdminRecords'],
    source: '18b §5.7',
  },
  {
    name: 'AdminAI',
    title: 'AI: providers and models',
    path: '/ai',
    sentence:
      'See that each model provider answers, set its key and its budget, keep prices as data, and see where the money went.',
    params: [
      { name: 'provider', in: 'query', type: 'id', about: 'The chosen provider' },
      {
        name: 'range',
        in: 'query',
        type: 'enum',
        values: ['24h', '7d', '28d'],
        default: '28d',
        note: 'The chapter gives no values for `range` (18b §1.2), and the mockup draws the spend of 28 days with no control. The spans are those of the other admin screens.',
      },
    ],
    lowestRole: 'support',
    mockup: 'mockups/screens/adminai/AdminAI.html',
    nav: { group: 'intelligence', entry: 'AI', tab: 'Providers and models' },
    servedBy: 'app',
    registersView: true,
    operations: [
      'provider.list',
      'provider.get',
      'model.list',
      'price.list',
      'price.usage',
      'audit.list',
      'provider.check',
      'provider.key_set',
      'provider.add',
      'model.save',
      'price.set',
      'provider.budget_set',
      'provider.disable',
      'provider.enable',
    ],
    marks: ['provider-<id>', 'price-<id>', 'spend'],
    barWords: 'the model providers',
    heldWhile: ['A key is being typed'],
    opens: ['AdminRoutes', 'AdminEvaluations', 'AdminRecords'],
    source: '18b §5.8',
  },
  {
    name: 'AdminRoutes',
    title: 'AI: tasks and routes',
    path: '/ai/routes',
    sentence:
      'See which provider and tier serve each model task, and change a route as one edit with a version and a rollback.',
    params: [
      {
        name: 'show',
        in: 'query',
        type: 'enum',
        values: ['most_used', 'all', 'starting_guess', 'tuned', 'in_shadow'],
        default: 'most_used',
      },
      { name: 'task', in: 'query', type: 'text', about: 'A model task, `<agent>.<task>` (22 §16.3)' },
      { name: 'version', in: 'query', type: 'number', about: 'A version of the route of the task' },
      { name: 'compare', in: 'query', type: 'number', about: 'The version to read it against' },
    ],
    lowestRole: 'support',
    mockup: 'mockups/screens/adminai/AdminRoutes.html',
    nav: { group: 'intelligence', entry: 'AI', tab: 'Tasks and routes' },
    servedBy: 'app',
    registersView: true,
    operations: [
      'model.task_list',
      'model.route_get',
      'model.route_history',
      'price.usage',
      'model.shadow_get',
      'model.task_update',
      'model.route_set',
      'model.route_rollback',
      'model.route_draft_save',
      'model.shadow_start',
    ],
    marks: ['task-<name>', 'pair-<n>', 'version-<n>'],
    barWords: 'the route of …',
    heldWhile: ['The route editor has unsaved edits'],
    opens: ['AdminAI', 'AdminEvaluations', 'AdminRecords'],
    source: '18b §5.9',
  },
  {
    name: 'AdminEvaluations',
    title: 'AI: evaluations and shadow runs',
    path: '/ai/evaluations',
    sentence:
      'Compare a candidate with what is live, on saved cases and then on real requests in shadow, before a person promotes it.',
    params: [
      { name: 'task', in: 'query', type: 'text', about: 'A model task (22 §16.3)' },
      { name: 'suite', in: 'query', type: 'id', about: 'A suite' },
      { name: 'run', in: 'query', type: 'id', about: 'One comparison' },
      { name: 'shadow', in: 'query', type: 'id', about: 'A shadow run' },
    ],
    lowestRole: 'support',
    mockup: 'mockups/screens/adminai/AdminEvaluations.html',
    nav: { group: 'intelligence', entry: 'AI', tab: 'Evaluations and shadow runs' },
    servedBy: 'app',
    registersView: true,
    operations: [
      'evaluation.list',
      'evaluation.get',
      'evaluation.run_get',
      'model.shadow_get',
      'model.route_history',
      'evaluation.run',
      'evaluation.case_save',
      'evaluation.case_remove',
      'evaluation.gate_set',
      'model.shadow_start',
      'model.shadow_stop',
      'playbook.shadow_start',
      'playbook.shadow_stop',
      'model.route_set',
      'model.route_rollback',
    ],
    marks: ['suite-<task>', 'case-<id>', 'result', 'shadow'],
    barWords: 'an evaluation',
    heldWhile: ['A case is being edited'],
    opens: ['AdminRoutes', 'AdminAI', 'AdminInstructions'],
    source: '18b §5.10',
  },
  {
    name: 'AdminInstructions',
    title: 'Instructions and playbooks',
    path: '/instructions',
    sentence:
      'Read and change the layers the platform owns: the locked safety layers, the platform base and the six product-type playbooks.',
    params: [
      { name: 'layer', in: 'query', type: 'text', about: 'A layer of the platform' },
      {
        name: 'playbook',
        in: 'query',
        type: 'enum',
        values: [
          'store_app',
          'browser_extension',
          'desktop_plugin',
          'open_source',
          'appliance',
          'business_platform',
        ],
        about: 'The product type of the playbook (27 §22, `products.type`)',
      },
      { name: 'version', in: 'query', type: 'number', about: 'A version of the layer or the playbook' },
      { name: 'compare', in: 'query', type: 'number', about: 'The version to read it against' },
      {
        name: 'view',
        in: 'query',
        type: 'enum',
        values: ['changes', 'whole', 'side_by_side'],
        default: 'changes',
      },
    ],
    lowestRole: 'support',
    mockup: 'mockups/screens/adminai/AdminInstructions.html',
    nav: { group: 'intelligence', entry: 'Instructions and playbooks' },
    servedBy: 'app',
    registersView: true,
    operations: [
      'instruction.list',
      'instruction.get',
      'playbook.list',
      'playbook.get',
      'evaluation.run_get',
      'instruction.draft_save',
      'playbook.draft_save',
      'instruction.promote',
      'playbook.promote',
      'instruction.rollback',
      'playbook.rollback',
    ],
    marks: ['layer-<name>', 'playbook-<type>', 'diff-<n>', 'gate'],
    barWords: 'a playbook',
    heldWhile: ['The editor has unsaved edits'],
    opens: ['AdminEvaluations', 'AdminKnowledge'],
    source: '18b §5.11',
  },
  {
    name: 'AdminKnowledge',
    title: 'Knowledge review',
    path: '/knowledge',
    sentence: 'Decide each proposed change to shared knowledge: add an item, merge two, or retire one.',
    params: [
      {
        name: 'source',
        in: 'query',
        type: 'enum',
        values: ['all', 'research', 'results', 'dated'],
        default: 'all',
        note: 'The chapter names research, results and a dated change. The written values follow the filters the mockup draws.',
      },
      { name: 'proposal', in: 'query', type: 'id', about: 'The open proposal' },
      { name: 'item', in: 'query', type: 'id', about: 'An item of shared knowledge' },
    ],
    lowestRole: 'support',
    mockup: 'mockups/screens/adminai/AdminKnowledge.html',
    nav: { group: 'intelligence', entry: 'Knowledge review' },
    servedBy: 'app',
    registersView: true,
    operations: [
      'review.list',
      'review.get',
      'knowledge.list',
      'knowledge.get',
      'knowledge.history',
      'review.approve',
      'review.reject',
      'review.ask',
      'review.rollback',
      'knowledge.propose',
      'knowledge.retire_now',
      'research.run_start',
    ],
    marks: ['proposal-<id>', 'diff-<n>', 'source-<n>', 'item-<id>'],
    barWords: 'a proposal',
    heldWhile: ['A reason is being typed'],
    opens: ['AdminEvaluations', 'AdminInstructions', 'AdminRulebook'],
    source: '18b §5.12',
  },
  {
    name: 'AdminRulebook',
    title: 'Rulebook',
    path: '/rulebook',
    sentence:
      "Keep the rulebook right: every place's routes, text tier and pacing, what is due for a check, and each proposed change.",
    params: [
      {
        name: 'filter',
        in: 'query',
        type: 'enum',
        values: ['all', 'networks', 'communities', 'due', 'changed'],
        default: 'all',
        note: 'The values are the filters the mockup draws.',
      },
      { name: 'venue', in: 'query', type: 'id', about: 'A place of the rulebook' },
      { name: 'change', in: 'query', type: 'id', about: 'A proposed change' },
    ],
    lowestRole: 'support',
    mockup: 'mockups/screens/adminai/AdminRulebook.html',
    nav: { group: 'intelligence', entry: 'Rulebook' },
    servedBy: 'app',
    registersView: true,
    operations: [
      'venue.list',
      'venue.due',
      'venue.get',
      'venue.request_list',
      'venue.verify',
      'venue.change_approve',
      'venue.change_reject',
      'venue.propose',
    ],
    marks: ['venue-<id>', 'change-<id>', 'diff-<n>', 'due'],
    barWords: 'a rulebook change',
    heldWhile: ['A confirm dialog is open'],
    opens: ['AdminKnowledge', 'AdminConnectors'],
    source: '18b §5.13',
  },
  {
    name: 'SignIn',
    title: 'Sign in',
    path: '/sign-in',
    sentence: 'A person of the platform team proves who they are and gets a session of the admin app.',
    params: [{ name: 'next', in: 'query', type: 'text', about: 'The address to open after' }],
    lowestRole: null,
    mockup: null,
    nav: null,
    servedBy: 'app',
    registersView: false,
    operations: [],
    marks: [],
    barWords: null,
    heldWhile: [],
    opens: [],
    source: '18b §5.0; 24 §4; 18a §7.1',
    note: "The admin app has its own sign-in: a main-app session is unknown to it. No admin form of the page is drawn; the main app's is mockups/screens/start/SignIn.html. The sign-in route is not an operation and no agent may call it (catalog §5). Open to anyone who is not signed in.",
  },
  {
    name: 'OAuthApprove',
    title: 'A coding agent asks to connect',
    path: '/oauth/authorize',
    sentence:
      'Let a person decide whether a coding agent may work on the admin server as them, and how far it may go.',
    params: [],
    lowestRole: 'support',
    mockup: 'mockups/screens/agentnative/OAuthApprove.html',
    nav: null,
    servedBy: 'admin-api',
    registersView: false,
    operations: ['mcp.login_approve', 'mcp.login_refuse', 'mcp.operation_list'],
    marks: [],
    barWords: null,
    heldWhile: [],
    opens: ['AdminRecords'],
    source: '18b §4.2, §5.0; 24 §5, §12',
    note: "The admin API serves its own copy, outside the app's route tree. The levels are Read only and Administer, for 8 hours each. The mockup is the main server's page: its organization picker (`org.list`) and `mcp.client_list` have no line in the admin registry. The query is the authorization request itself, not view state.",
  },
] as const satisfies readonly AdminScreenEntry[];

export type AdminScreenName = (typeof adminScreens)[number]['name'];
export const adminScreenNameSchema = z.enum(adminScreens.map((screen) => screen.name));

/**
 * Lines that belong to every admin screen: the caller, the registry, the screen list, views and intents.
 * Chapter 20 section 4 ("Any admin screen" and "The admin agent bar"), chapter 18b section 5.0.
 */
export const adminShellOperations = [
  'mcp.whoami',
  'mcp.operation_list',
  'mcp.operation_get',
  'gui.manifest',
  'gui.view_list',
  'gui.view_state_get',
  'gui.intent_send',
  'gui.link_set',
  'gui.link_remove',
  'gui.prefs_get',
  'gui.prefs_set',
  'gui.view_register',
  'gui.view_state_put',
  'gui.view_result_post',
  'gui.showing_stop',
  'gui.showing_resume',
] as const satisfies readonly AdminOperationName[];

/** Lines no screen is drawn for: the platform owner runs them with the `ops` tool. 18b section 5.0, 24 section 12. */
export const adminOperationsWithoutScreen = [
  'staff.invite',
  'staff.role_set',
  'staff.remove',
] as const satisfies readonly AdminOperationName[];

const screenByName = new Map<string, AdminScreenEntry>(adminScreens.map((screen) => [screen.name, screen]));

export function adminScreen(name: AdminScreenName): AdminScreenEntry {
  const screen = screenByName.get(name);
  if (screen === undefined) throw new Error(`Not in the screen list: ${name}`);
  return screen;
}

export const isAdminScreen = (name: string): name is AdminScreenName => screenByName.has(name);

/** The screens that call a line, the lines of every screen left aside. */
export function adminScreensCalling(operation: AdminOperationName): readonly AdminScreenEntry[] {
  return [...screenByName.values()].filter((screen) => screen.operations.includes(operation));
}
