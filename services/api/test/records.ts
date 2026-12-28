/**
 * The ids in the input of an operation: where they stand, and a record of another product for each of them.
 * For `conforms.ts`. Chapter 26 section 5.
 */
import { codonic, people, type TestApp } from '@superseo/api/testing';
import { type OperationContract, unwrapped } from '@superseo/api-contract/ops';
import {
  buildBrowserSession,
  buildConnection,
  buildHandoff,
  buildRecording,
} from '@superseo/testing/builders/connections_browser';
import {
  buildApproval,
  buildDraft,
  buildLink,
  buildPlacement,
  buildStandingApproval,
} from '@superseo/testing/builders/draft';
import {
  buildAgent,
  buildAgentNote,
  buildChatMessage,
  buildChatThread,
  buildInstruction,
  buildOrgLesson,
  buildRun,
} from '@superseo/testing/builders/knowledge_agents';
import { buildFile } from '@superseo/testing/builders/mcp_events_platform';
import {
  buildInsight,
  buildMetricSource,
  buildReading,
  buildRevision,
  buildSample,
} from '@superseo/testing/builders/measurement';
import {
  buildLead,
  buildLeadFact,
  buildLeadPerson,
  buildMailbox,
  buildMailMessage,
  buildMailThread,
  buildSequence,
} from '@superseo/testing/builders/outreach';
import { buildCampaign, buildPlan, buildPlanItem, buildTask } from '@superseo/testing/builders/plans';
import {
  buildAudience,
  buildFact,
  buildNeverSay,
  buildProductSource,
} from '@superseo/testing/builders/product';
import {
  buildAgentTrial,
  buildAudit,
  buildAuditFinding,
  buildCitedSource,
  buildEarnedLink,
  buildNamedProduct,
  buildPageSet,
  buildPrompt,
  buildPromptSet,
  buildQueryGroup,
  buildSampleRound,
  buildSitePage,
  buildTrackedQuery,
  buildVenueListing,
} from '@superseo/testing/builders/search_answers';
import {
  buildAsset,
  buildCaptureScript,
  buildInstallPath,
  buildStoreExperiment,
  buildStoreListing,
  buildStoreReview,
} from '@superseo/testing/builders/stores_oss';
import { buildOpportunity, buildVenue } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import type { z } from 'zod';

type Make = (app: TestApp, product_id: string) => Promise<{ readonly id: string }>;
const org_id = codonic.id;
const owner_identity_id = people.dana.identityId;

const lead: Make = ({ build }, product_id) => buildLead(build, { org_id, product_id });
const session: Make = ({ build }, product_id) => buildBrowserSession(build, { org_id, product_id });
const agent: Make = async ({ build, database }, product_id) => {
  const held = await database.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .selectFrom('agents')
      .select('id')
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .executeTakeFirst(),
  );
  return held ?? buildAgent(build, { org_id, product_id });
};
const campaign: Make = async ({ build }, product_id) => {
  const audience = await buildAudience(build, { org_id, product_id });
  return buildCampaign(build, { org_id, product_id, audience_id: audience.id });
};
const plan: Make = async ({ build, database }, product_id) => {
  const held = await database.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .selectFrom('plans')
      .select('id')
      .where('org_id', '=', org_id)
      .where('product_id', '=', product_id)
      .executeTakeFirst(),
  );
  return held ?? buildPlan(build, { org_id, product_id });
};
const promptSet: Make = ({ build }, product_id) => buildPromptSet(build, { org_id, product_id });
const chatThread: Make = ({ build }, product_id) =>
  buildChatThread(build, { org_id, product_id, owner_identity_id });
const mailThread: Make = async (app, product_id) => {
  const { build } = app;
  const { id: lead_id } = await lead(app, product_id);
  const connection = await buildConnection(build, { org_id });
  const mailbox = await buildMailbox(build, {
    org_id,
    owner_member_id: people.dana.membershipId,
    connection_id: connection.id,
  });
  return buildMailThread(build, { org_id, lead_id, mailbox_id: mailbox.id });
};

/** A record of a product, by the kind that it has in events and in the input. */
const kinds = {
  agent,
  agent_note: async (app, product_id) =>
    buildAgentNote(app.build, { org_id, agent_id: (await agent(app, product_id)).id }),
  agent_trial: ({ build }, product_id) => buildAgentTrial(build, { org_id, product_id }),
  approval: ({ build }, product_id) => buildApproval(build, { org_id, product_id }),
  asset: ({ build }, product_id) => buildAsset(build, { org_id, product_id }),
  audience: ({ build }, product_id) => buildAudience(build, { org_id, product_id }),
  audit: ({ build }, product_id) => buildAudit(build, { org_id, product_id }),
  audit_finding: async ({ build }, product_id) => {
    const audit = await buildAudit(build, { org_id, product_id });
    return buildAuditFinding(build, { org_id, product_id, audit_id: audit.id });
  },
  browser_session: session,
  campaign,
  cited_source: ({ build }, product_id) => buildCitedSource(build, { org_id, product_id }),
  capture_script: ({ build }, product_id) => buildCaptureScript(build, { org_id, product_id }),
  chat_message: async (app, product_id) =>
    buildChatMessage(app.build, {
      org_id,
      owner_identity_id,
      thread_id: (await chatThread(app, product_id)).id,
    }),
  chat_thread: chatThread,
  draft: async ({ build }, product_id) => (await buildDraft(build, { org_id, product_id })).draft,
  draft_version: async ({ build }, product_id) => (await buildDraft(build, { org_id, product_id })).version,
  earned_link: ({ build }, product_id) => buildEarnedLink(build, { org_id, product_id }),
  fact: ({ build }, product_id) => buildFact(build, { org_id, product_id }),
  file: ({ build }, product_id) => buildFile(build, { org_id, product_id }),
  handoff: async (app, product_id) =>
    buildHandoff(app.build, { org_id, session_id: (await session(app, product_id)).id }),
  insight: ({ build }, product_id) => buildInsight(build, { org_id, product_id }),
  install_path: ({ build }, product_id) => buildInstallPath(build, { org_id, product_id }),
  instruction: ({ build }, product_id) => buildInstruction(build, { org_id, layer: 'product', product_id }),
  lead,
  lead_fact: async (app, product_id) =>
    buildLeadFact(app.build, { org_id, lead_id: (await lead(app, product_id)).id }),
  lead_person: async (app, product_id) =>
    buildLeadPerson(app.build, { org_id, lead_id: (await lead(app, product_id)).id }),
  link: ({ build }, product_id) => buildLink(build, { org_id, product_id }),
  mail_message: async (app, product_id) =>
    buildMailMessage(app.build, { org_id, thread_id: (await mailThread(app, product_id)).id }),
  mail_thread: mailThread,
  metric_source: ({ build }, product_id) => buildMetricSource(build, { org_id, product_id }),
  named_product: ({ build }, product_id) => buildNamedProduct(build, { org_id, product_id }),
  never_say: ({ build }, product_id) => buildNeverSay(build, { org_id, product_id }),
  opportunity: async ({ build }, product_id) =>
    buildOpportunity(build, { org_id, product_id, venue_id: (await buildVenue(build)).id }),
  org_lesson: ({ build }, product_id) => buildOrgLesson(build, { org_id, product_id }),
  page_set: ({ build }, product_id) => buildPageSet(build, { org_id, product_id }),
  placement: async ({ build }, product_id) =>
    buildPlacement(build, { org_id, product_id, venue_id: (await buildVenue(build)).id }),
  plan_item: async (app, product_id) =>
    buildPlanItem(app.build, { org_id, product_id, plan_id: (await plan(app, product_id)).id }),
  product: async (_, product_id) => ({ id: product_id }),
  product_source: ({ build }, product_id) => buildProductSource(build, { org_id, product_id }),
  prompt: ({ build }, product_id) => buildPrompt(build, { org_id, product_id }),
  prompt_set: promptSet,
  query_group: ({ build }, product_id) => buildQueryGroup(build, { org_id, product_id }),
  reading: ({ build }, product_id) => buildReading(build, { org_id, product_id }),
  recording: async (app, product_id) =>
    buildRecording(app.build, { org_id, session_id: (await session(app, product_id)).id }),
  revision: async (app, product_id) => {
    const insight = await buildInsight(app.build, { org_id, product_id });
    return buildRevision(app.build, {
      org_id,
      product_id,
      campaign_id: (await campaign(app, product_id)).id,
      insight_ids: [insight.id],
    });
  },
  run: ({ build }, product_id) => buildRun(build, { org_id, product_id }),
  sample: async (app, product_id) => {
    const { build } = app;
    const prompt = await buildPrompt(build, { org_id, product_id });
    const set = await promptSet(app, product_id);
    const round = await buildSampleRound(build, { org_id, product_id, prompt_set_id: set.id });
    return buildSample(build, { org_id, product_id, prompt_id: prompt.id, round_id: round.id });
  },
  sample_round: async (app, product_id) =>
    buildSampleRound(app.build, {
      org_id,
      product_id,
      prompt_set_id: (await promptSet(app, product_id)).id,
    }),
  sequence: ({ build }, product_id) => buildSequence(build, { org_id, product_id }),
  site_page: ({ build }, product_id) => buildSitePage(build, { org_id, product_id }),
  standing_approval: async ({ build }, product_id) =>
    buildStandingApproval(build, { org_id, product_id, venue_id: (await buildVenue(build)).id }),
  store_experiment: ({ build }, product_id) => buildStoreExperiment(build, { org_id, product_id }),
  store_listing: ({ build }, product_id) => buildStoreListing(build, { org_id, product_id }),
  store_review: ({ build }, product_id) => buildStoreReview(build, { org_id, product_id }),
  task: ({ build }, product_id) => buildTask(build, { org_id, product_id }),
  tracked_query: ({ build }, product_id) => buildTrackedQuery(build, { org_id, product_id }),
  venue_listing: async ({ build }, product_id) =>
    buildVenueListing(build, { org_id, product_id, venue_id: (await buildVenue(build)).id }),
} satisfies Readonly<Record<string, Make>>;
type Kind = keyof typeof kinds;

/** What a field names, where its own name does not say it. */
const byField: Readonly<Record<string, Kind>> = {
  after_task: 'task',
  answers: 'insight',
  audience_ids: 'audience',
  capture: 'file',
  entry: 'never_say',
  experiment: 'store_experiment',
  finding: 'audit_finding',
  item: 'plan_item',
  lesson: 'org_lesson',
  listing_text: 'draft_version',
  message: 'mail_message',
  note: 'agent_note',
  other_lead: 'lead',
  page: 'site_page',
  parent_placement: 'placement',
  parent_run: 'run',
  person: 'lead_person',
  referred_from_lead: 'lead',
  replaces: 'insight',
  replaces_fact: 'fact',
  review: 'store_review',
  round: 'sample_round',
  session: 'browser_session',
  source: 'product_source',
  source_ids: 'product_source',
  sources_read: 'product_source',
  trial: 'agent_trial',
};

/** The same word is another record in these groups. */
const byGroup: Readonly<Record<string, Readonly<Record<string, Kind>>>> = {
  agent: { thread: 'chat_thread' },
  chat: { thread: 'chat_thread', message: 'chat_message', anchor: 'draft' },
  insight: { source: 'metric_source' },
  metric: { group: 'query_group', source: 'metric_source' },
  product: { node: 'campaign' },
  sample: { group: 'query_group', source: 'cited_source' },
  standing: { examples: 'approval' },
  source: { listing: 'venue_listing' },
  store: { listing: 'store_listing' },
  thread: { thread: 'mail_thread' },
  venue: { listing: 'venue_listing' },
};

/** What every product of an organization shares, and what belongs to a person or to the platform. */
const shared = new Set([
  'account',
  'connection',
  'device',
  'identity',
  'invitation',
  'knowledge_item',
  'login',
  'mailbox',
  'member',
  'membership',
  'notification',
  'own_type',
  'owner',
  'owner_member',
  'profile',
  // Kept by the kind beside it, or by no kind at all, as in a filter of a log.
  'record',
  'query',
  'runner',
  'schedule',
  'support_session',
  'token',
  'vault_entry',
  'venue',
  'version',
  'view',
  'webhook',
]);

export interface IdPlace {
  /** The way to it in the input: names of fields, and numbers in a list. */
  readonly path: readonly (string | number)[];
  /** `campaign`, for `campaign_id` and for each of `campaign_ids`. */
  readonly word: string;
  /** What `kind` beside it says. */
  readonly beside: string | null;
  /** The example leaves it out, and the contract takes it. */
  readonly isAdded: boolean;
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The ids that the input holds, and those that the contract takes beside them. */
export function idPlaces(contract: OperationContract, input: Record<string, unknown>): IdPlace[] {
  const found: IdPlace[] = [];
  const go = (value: unknown, path: readonly (string | number)[], beside: string | null): void => {
    if (typeof value === 'string' && uuid.test(value)) {
      const name = String(path.findLast((part) => typeof part === 'string') ?? '');
      found.push({ path, word: name.replace(/_ids?$/, ''), beside, isAdded: false });
    } else if (Array.isArray(value)) value.forEach((one, at) => void go(one, [...path, at], beside));
    else if (isRecord(value)) {
      const said = (name: string) => (typeof value[name] === 'string' ? value[name] : null);
      for (const [name, held] of Object.entries(value)) {
        const ofRecord = said(`${name.replace(/_id$/, '')}_kind`);
        const isOne = name === 'id' || name.endsWith('record_id');
        go(held, [...path, name], ofRecord ?? (isOne ? said('kind') : null));
      }
    }
  };
  go(input, [], null);
  for (const [name, field] of Object.entries(contract.input.shape as Record<string, z.core.$ZodType>)) {
    if (input[name] !== undefined && input[name] !== null) continue;
    const schema = unwrapped(field);
    const isList = isType(schema, 'array');
    const one = isList ? unwrapped((schema as z.core.$ZodArray)._zod.def.element) : schema;
    if (!isId(one)) continue;
    found.push({
      path: isList ? [name, 0] : [name],
      word: name.replace(/_ids?$/, ''),
      beside: null,
      isAdded: true,
    });
  }
  return found;
}

const isType = (schema: z.core.$ZodType, type: string): boolean =>
  (schema as z.core.$ZodTypes)._zod.def.type === type;
const isId = (schema: z.core.$ZodType): boolean =>
  isType(schema, 'string') && (schema as z.core.$ZodUUID)._zod.def.format === 'uuid';

/** The input with another id in this place. */
export function withId(
  input: Record<string, unknown>,
  { path }: IdPlace,
  id: string,
): Record<string, unknown> {
  const copy = structuredClone(input);
  let at = copy as Record<string | number, unknown>;
  path.slice(0, -1).forEach((part, index) => {
    at[part] ??= typeof path[index + 1] === 'number' ? [] : {};
    at = at[part] as Record<string | number, unknown>;
  });
  at[path.at(-1) ?? ''] = id;
  return copy;
}

/** A record of this product for this place. Null: what it names is no product's. */
export async function recordOf(
  app: TestApp,
  group: string,
  { word, beside, path }: IdPlace,
  productId: string,
): Promise<string | null> {
  const name = beside ?? word;
  if (shared.has(name)) return null;
  const kind = byGroup[group]?.[name] ?? byField[name] ?? (name in kinds ? (name as Kind) : undefined);
  if (kind === undefined) throw new Error(`Say in test/records.ts what ${group} means by ${path.join('.')}`);
  return (await kinds[kind](app, productId)).id;
}

/** The product that the records of these ids work for. Null: none of them has one. */
export async function productOf(app: TestApp, ids: readonly string[]): Promise<string | null> {
  if (ids.length === 0) return null;
  return app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    const { rows: tables } = await sql<{ name: string }>`
      select c.table_name as name from information_schema.columns c
        join information_schema.columns i using (table_schema, table_name)
      where c.table_schema = 'public' and c.column_name = 'product_id' and i.column_name = 'id'
        and i.data_type = 'uuid'`.execute(trx);
    const own = tables.map(
      ({ name }) => sql`select product_id from ${sql.table(name)} where id = any(${ids}::uuid[])`,
    );
    const through = [
      ['draft_versions', 'draft_id', 'drafts'],
      ['mail_threads', 'lead_id', 'leads'],
      ['lead_people', 'lead_id', 'leads'],
      ['lead_facts', 'lead_id', 'leads'],
      ['agent_notes', 'agent_id', 'agents'],
      ['handoffs', 'session_id', 'browser_sessions'],
      ['recordings', 'session_id', 'browser_sessions'],
      ['chat_messages', 'thread_id', 'chat_threads'],
    ].map(
      ([table = '', by = '', parent = '']) =>
        sql`select p.product_id from ${sql.table(table)} t join ${sql.table(parent)} p
            on p.id = ${sql.ref(`t.${by}`)} where t.id = any(${ids}::uuid[])`,
    );
    const { rows } = await sql<{ product_id: string }>`
      select product_id from (${sql.join(
        [sql`select id as product_id from products where id = any(${ids}::uuid[])`, ...own, ...through],
        sql` union all `,
      )}) as found where product_id is not null limit 1`.execute(trx);
    return rows[0]?.product_id ?? null;
  });
}
