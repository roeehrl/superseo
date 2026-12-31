/** Both apps with their whole screen lists and a small page on every screen, for the tests of the frame. */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { levelNeeded } from '@superseo/api-contract/manifest/access';
import { fieldTag, operationMethod, operationPath } from '@superseo/api-contract/ops';
import { adminContractLoaders } from '@superseo/api-contract/ops/admin';
import { isBuiltContract } from '@superseo/api-contract/ops/contract';
import { mainContractLoaders } from '@superseo/api-contract/ops/main';
import {
  callTool,
  canBeReleased,
  mainOperations,
  type OperationEntry,
} from '@superseo/api-contract/registry';
import { adminWords } from '@superseo/i18n/admin';
import { mainWords } from '@superseo/i18n/main';
import { fixedId } from '@superseo/testing/ids';
import { Button, Heading, Text } from '@superseo/ui';
import type { ComponentType } from 'react';
import { z } from 'zod';
import { ActButton } from '../src/answer/index.ts';
import type { JsonSchema } from '../src/call/print.ts';
import { useActOperation } from '../src/data/use-act.ts';
import { type AppDefinition, contractOf, type ScreenInfo } from '../src/define/app.ts';
import { freshRules } from '../src/define/fresh.ts';
import type { AppSource } from '../src/define/generate.ts';
import type { DataOf, ScreenDefinition } from '../src/define/index.ts';
import { Frame } from '../src/shell/index.ts';
import { type Answers, broken, codonic, ok, screenTests } from '../src/testing/index.ts';

/** What each test page has: a heading, a control that calls, one that calls nothing, and a line of text. */
export const hidden = 'a sentence that stands on the page';
const confirmed = 'fact.confirm';
function Small({ name }: { name: string }) {
  return (
    <>
      <Heading level={1}>{name}</Heading>
      <Text>{hidden}</Text>
      <Button label="Look closer" anchor="closer" onPress={() => {}} />
      {name === 'Main' ? <Confirm /> : null}
    </>
  );
}

function Confirm() {
  const act = useActOperation(confirmed);
  return <ActButton act={act} input={{ fact_id: mrfix }} label="Confirm the fact" anchor="confirm" />;
}

/** What a test puts on a screen in place of the small page. */
export const pages: Partial<Record<string, ComponentType>> = {};
function PageOf({ name }: { name: string }) {
  const Own = pages[name];
  return Own === undefined ? <Small name={name} /> : <Own />;
}

const loaderOf = ({ name }: ScreenInfo) => [
  name,
  async () => ({
    default: {
      name,
      Component: () => <PageOf name={name} />,
      title: () => `The ${name}`,
    } as unknown as ScreenDefinition,
  }),
];

const appOf = ({ server, home, screens, operations }: AppSource): AppDefinition => ({
  server,
  home,
  screens,
  registry: Object.fromEntries(screens.map(loaderOf)),
  words: server === 'main' ? mainWords : adminWords,
  operations: Object.fromEntries(
    operations.map(({ name, effect, release, role }) => [name, [effect, release, role]]),
  ),
  fresh: freshRules[server],
  contracts: server === 'main' ? mainContractLoaders : adminContractLoaders,
  Frame,
});
/** The list as the script of the app makes it. The script is of Node, so it runs there. */
const sourceOf = (app: 'app' | 'admin'): AppSource =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        "const { source } = await import('./scripts/generate.ts'); console.log(JSON.stringify(source));",
      ],
      { cwd: join(process.cwd(), '../../apps', app), encoding: 'utf8', maxBuffer: 1 << 26 },
    ),
  );
export const mainApp = appOf(sourceOf('app'));
export const adminApp = appOf(sourceOf('admin'));
export const main = screenTests(mainApp, 'main');
export const admin = screenTests(adminApp, 'admin');

const at = '2027-01-11T09:00:00.000Z';
export const mrfix = fixedId('product', 'mrfix');
export const pad = fixedId('product', 'pad');
export const productRow = (id: string, key: string, name: string, more: object = {}) => ({
  id,
  key,
  name,
  type: 'store_app',
  one_line: 'Finds a repair in a minute',
  state: 'planned',
  state_reason: null,
  state_changed_at: at,
  onboarding: null,
  paused: false,
  paused_by: null,
  paused_at: null,
  waits: { tasks: 0, approvals: 0, handoffs: 0, questions: 0, decisions: 0, total: 0 },
  created_at: at,
  ...more,
});
/** A product as its changes answer it, and as `product.get` does with its numbers. */
export const changedProduct = (id: string, key: string, name: string, more: object = {}) => ({
  ...productRow(id, key, name),
  traits: [],
  surfaces: ['search', 'answers', 'stores', 'communities'],
  languages: [],
  weekly_minutes: 60,
  sample_day: 'monday',
  pause: null,
  profile_reminder_at: null,
  profile_go_on_at: null,
  sources: 1,
  supervisor: null,
  learner_run: null,
  created_by: null,
  ...more,
});
export const productOf = (id: string, key: string, name: string, more: object = {}) => ({
  ...changedProduct(id, key, name),
  window: { from: '2026-12-15', to: '2027-01-11' },
  readings: [],
  first_reading_on: null,
  ...more,
});

const never = { is_on: false, changed_by: null, changed_at: null };
export const organizationOf = (more: object = {}) => ({
  org_id: codonic,
  plan: 'team',
  name: 'Codonic',
  time_zone: 'Europe/Berlin',
  default_language: 'en',
  other_languages: [],
  created_at: at,
  pauses: { agents: never, outbound: never },
  platform_stops: [],
  ...more,
});

export const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };

export const viewId = fixedId('gui_view', 'one');
export const viewOf = (link: object | null = null, stopped = false) =>
  ({
    view: {
      id: viewId,
      screen: 'Main',
      params: {},
      focused: true,
      dirty: false,
      reported_at: at,
      focused_at: at,
      link,
      stopped,
    },
  }) as never;

export const notices = (items: readonly object[] = [], open = { stop: 0, needs_you: 0 }, fresh = 0) => ({
  items,
  next_cursor: null,
  counts: { new: fresh, open },
});

const approvalOf = (key: string): DataOf<'main', 'approval.list'>['items'][number] => ({
  id: fixedId('approval', key),
  kind: 'item',
  state: 'pending',
  operation: 'draft.post',
  title: 'A post for MrFix',
  product_id: mrfix,
  product: { id: mrfix, name: 'MrFix' },
  campaign_id: null,
  campaign: null,
  task_id: null,
  draft_id: null,
  draft_version_id: null,
  draft_version: null,
  newer_version: null,
  record: null,
  standing_kind: null,
  text_kind: null,
  language: null,
  route: null,
  venue_id: null,
  place: null,
  text_tier: null,
  account_id: null,
  account: null,
  mailbox_id: null,
  mailbox: null,
  author_kind: null,
  author: null,
  payload_hash: 'a'.repeat(64),
  fingerprint: 'aaaa aaaa aaaa',
  text: null,
  sends: { total: 1, done: 0 },
  asked: { kind: 'person', by: dana, run_id: null, at, note: null },
  waits: null,
  second_reader: null,
  standing_approval: null,
  proposed_standing: null,
  checks: null,
  may_approve: { allowed: true, why: null },
  expires_at: null,
  leaves_at: null,
  use_by: null,
  decided: null,
  decision_note: null,
  used_at: null,
  refused: null,
  cancelled: null,
  voided: null,
  expired_at: null,
  placement: null,
  left_until: null,
  notice: null,
  created_at: at,
});
const approvals: DataOf<'main', 'approval.list'> = {
  items: [approvalOf('one'), approvalOf('two')],
  next_cursor: null,
  summary: null,
  approver: { rule: 'any_member', members: [dana] },
};

/** A week in which nothing left by itself, and whose review waits. */
const week: DataOf<'main', 'weekly.get'> = {
  week: '2027-01-04',
  ends_on: '2027-01-10',
  time_zone: 'Europe/Berlin',
  review: null,
  is_due: true,
  closed: null,
  is_first: false,
  first_full_review_on: null,
  counts: { went_out: 0, decided_without: 0, asked: 0 },
  went_out: { items: [], opened: [], why_none: null },
  how_it_did: {
    went_out: 0,
    still_up: 0,
    removed: 0,
    answered: 0,
    held: 0,
    held_by_a_check: 0,
    held_by_the_second_reader: 0,
    held_by_writer: 0,
    request_wait_hours: null,
    complaints: 0,
    account_warnings: 0,
    spent_micros: 0,
    budget_cents: 0,
    by_standing: [],
    lessons_applied: [],
    days: [],
  },
  held: [],
  decided_without: { items: [], default_wait_hours: 72 },
  standing: { working: [], paused: [], ending: [], proposed: [] },
  questions: [],
  outside_lessons: [],
  rollback_tasks: [],
  only_you: { tasks: [], others: [] },
  runs_alone: { until: null, first_stop_at: null, first_stop: null },
};

/** What the frame of the main app reads on every page. A test puts its own over them. */
export const mainAnswers = {
  'gui.view_register': ok(viewOf()),
  'gui.view_state_put': ok(viewOf()),
  'gui.manifest': broken,
  'product.list': ok({
    items: [productRow(mrfix, 'mrfix', 'MrFix'), productRow(pad, 'pad', 'Pad')],
    next_cursor: null,
  }),
  'product.get': ok(productOf(mrfix, 'mrfix', 'MrFix')),
  'org.get': ok(organizationOf()),
  'agent.list': ok({ items: [], day_started_at: at, read_at: at }),
  'budget.get': broken,
  'notification.list': ok(notices()),
  'approval.list': ok(approvals),
  'thread.list': broken,
  'venue.opportunity_list': broken,
  'insight.list': ok({ items: [], next_cursor: null }),
  'chat.thread_list': ok({ items: [], next_cursor: null }),
  'weekly.get': ok(week),
} as unknown as Answers<'main'>;

export const adminAnswers = {
  'gui.view_register': ok(viewOf()),
  'gui.view_state_put': ok(viewOf()),
  'gui.manifest': broken,
  'abuse.list': broken,
  'review.list': broken,
  'kill.list': broken,
  'support.view_as_list': broken,
} as unknown as Answers<'admin'>;

/* The registry, as `mcp.operation_list` and `mcp.operation_get` answer it. One line is above the role. */

export const aboveRole = 'org.delete';
const lineOf = (line: OperationEntry) => ({
  name: line.name,
  group: line.group,
  sentence: line.sentence,
  effect: line.effect,
  release: line.release,
  can_be_released: canBeReleased(line),
  agents: line.agents,
  never: line.agents === 'never' ? { reason: line.never.reason, screen: line.never.screen } : null,
  role: line.role,
  in_role: line.name !== aboveRole,
  level: levelNeeded(line, 'main'),
  tool: line.agents === 'never' ? null : callTool(line),
  screen: line.screen,
});

/** Null for an operation without a contract yet. */
export async function schemaOf(name: string): Promise<JsonSchema | null> {
  const contract = await contractOf(mainApp, name);
  if (!isBuiltContract(contract)) return null;
  return z.toJSONSchema(contract.input, {
    io: 'input',
    reused: 'inline',
    override: ({ zodSchema, jsonSchema }) => {
      if (jsonSchema.format !== undefined) delete jsonSchema.pattern;
      if (fieldTag(zodSchema)?.kind === 'secret') jsonSchema.writeOnly = true;
    },
  }) as JsonSchema;
}

export async function registryAnswers(names: readonly string[]) {
  const lines = mainOperations.filter(({ name }) => names.includes(name)) as readonly OperationEntry[];
  const details = new Map<string, object>();
  for (const line of lines)
    details.set(line.name, {
      ...lineOf(line),
      method: operationMethod(line.effect),
      path: operationPath(line),
      workflow_tools: [],
      input_schema: await schemaOf(line.name),
    });
  return {
    'mcp.operation_list': ok({
      items: lines.map(lineOf),
      next_cursor: null,
      total: lines.length,
      groups: [],
    }),
    'mcp.operation_get': ({ name }: { name: string }) => ok(details.get(name)),
  } as unknown as Answers<'main'>;
}
