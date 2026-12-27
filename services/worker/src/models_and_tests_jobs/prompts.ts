/**
 * The call that a case makes of an agent's task under one version of the instructions, put together as a run of the
 * agent puts it together (chapter 22 section 1.3): the stored layers, the job, the reference data of the case, and
 * its texts from outside, each in its fence.
 *
 * A case holds what the agent had read, so a case that is graded by its answer offers no tool. One that is graded by
 * its end state does: see `end-state.ts`.
 */
import {
  type AgentCatalog,
  type Contracts,
  closingOf,
  loadLayers,
  type OwnType,
  offeredOperations,
  openingOf,
  ownTypeReach,
  type PromptBlock,
  reachOf,
  systemOf,
  toolsFor,
} from '@superseo/agents';
import { type AgentTypeKey, agentType } from '@superseo/api-contract/manifest/agents';
import type { ModelTaskKey } from '@superseo/api-contract/manifest/model-tasks';
import type { Trx } from '@superseo/db';
import type { EvaluationCase, Message, OutputShape } from '@superseo/llm';
import { shapeOfJson } from '@superseo/llm';
import { sql } from 'kysely';
import { shapesOf } from '../../../../packages/agents/src/conversation.ts';
import {
  closingTextOf,
  textOf,
  titleOf,
  type VersionRow,
} from '../../../../packages/agents/src/prompt/layers.ts';
import { fencer } from '../../../../packages/agents/src/tools.ts';
import { playbookOfLayer } from '../api.ts';
import { type Extras, extrasOf } from './case-input.ts';
import type { Prepared } from './fixed-prompts.ts';

interface Part {
  readonly agent: AgentTypeKey;
  readonly result?: string;
  /** For a type that is only ever started in a mode. */
  readonly mode?: string;
}

/** The part of a run that each task is, as `phases` of its type has it. */
function partOf(task: ModelTaskKey, { mode }: Extras): Part {
  switch (task) {
    case 'orchestrator.turn':
      return { agent: 'orchestrator' };
    case 'supervisor.step':
    case 'chat.reply':
      return { agent: 'supervisor' };
    case 'learner.read':
      return { agent: 'learner' };
    case 'learner.profile':
      return { agent: 'learner', result: 'profile' };
    case 'researcher.search':
      return { agent: 'researcher' };
    case 'researcher.report':
      return { agent: 'researcher', result: 'report' };
    case 'auditor.check':
      return { agent: 'auditor', result: 'audit' };
    case 'planner.plan':
      return { agent: 'planner', result: 'plan' };
    case 'listener.score':
      return { agent: 'listener', result: mode === 'watched' ? 'watched' : 'scores' };
    case 'drafter.write':
      return { agent: 'drafter', result: 'proposal' };
    case 'drafter.brief':
      return { agent: 'drafter', result: 'brief' };
    case 'reviewer.check':
      return { agent: 'reviewer', result: 'review' };
    case 'outreach.qualify':
      return mode === 'find'
        ? { agent: 'outreach', result: 'candidates', mode }
        : { agent: 'outreach', result: 'qualification', mode: 'qualify' };
    case 'outreach.write':
      return { agent: 'outreach', result: 'written', mode: 'write' };
    case 'sorter.classify':
      return { agent: 'sorter', result: 'sorted' };
    case 'analyst.read':
      return { agent: 'analyst', result: 'read' };
    case 'analyst.revise':
      return { agent: 'analyst', result: 'revise' };
    case 'operator.act':
      // It only runs in a mode. A case that names none, as one that an organization saved, is on the open web.
      return { agent: 'operator', result: 'outcome', mode: mode ?? 'open_web' };
    default:
      throw new Error(`No suite can be run for ${task}`);
  }
}

export interface Prompts {
  readonly catalog: AgentCatalog;
  readonly contracts: Contracts;
}

/** Who answers: a type of the platform, or a type of the organization's own that stands on one. */
export interface Answerer {
  readonly base: AgentTypeKey;
  readonly shape: OutputShape | undefined;
  readonly tools: ReturnType<typeof toolsFor>;
}

export function answererOf(
  { catalog, contracts }: Prompts,
  task: ModelTaskKey,
  one: EvaluationCase,
  own: OwnType | null = null,
): Answerer {
  if (own !== null) {
    const { profile, operations } = ownTypeReach(own.base, own.mcpServerUrl !== null);
    return {
      base: own.base,
      shape: shapeOfJson({ ...own.resultSchema }),
      tools: toolsFor(offeredOperations(profile, operations, { custom: true }), contracts),
    };
  }
  const { agent, result, mode = null } = partOf(task, extrasOf(one));
  const shape = result === undefined ? undefined : shapesOf(catalog.get(agent).results)[result];
  if (result !== undefined && shape === undefined) throw new Error(`The ${agent} has no result ${result}`);
  const { profile, operations } = reachOf(agent, mode);
  return { base: agent, shape, tools: toolsFor(offeredOperations(profile, operations), contracts) };
}

/** The prompt with the case in it. */
export function callFor(
  { shape }: Pick<Answerer, 'shape'>,
  layers: readonly PromptBlock[],
  { input }: EvaluationCase,
  readAt: Date,
): Prepared & { readonly closing: string } {
  const { fenced } = fencer();
  const block = (layer: number, title: string, text: string): PromptBlock => ({
    layer,
    subject: null,
    title,
    text,
  });
  const blocks = [
    ...layers,
    block(8, 'The job', input.job),
    ...(input.reference ?? []).map(({ name, text }) => block(9, name, text)),
    ...(input.outside ?? []).map(({ source, text }) =>
      block(10, 'page', fenced({ from: 'page', source, read_at: readAt.toISOString(), text })),
    ),
  ];
  const opening = openingOf(blocks, 'Begin.');
  const images = (input.images ?? []).map((file) => ({ type: 'image' as const, file }));
  const first = { role: 'user', parts: [...images, ...opening.parts] } as Message;
  return {
    system: systemOf(blocks),
    messages: [first],
    ...(shape === undefined ? {} : { output: shape }),
    closing: closingOf(blocks),
  };
}

export interface StoredVersion extends VersionRow {
  readonly instruction_id: string;
  readonly layer: string;
  readonly agent_type: string | null;
  readonly agent_id: string | null;
  readonly product_id: string | null;
  readonly campaign_id: string | null;
  readonly product_type: string | null;
}

export async function readVersion(trx: Trx, orgId: string | null, id: string): Promise<StoredVersion> {
  return trx
    .selectFrom('instruction_versions as v')
    .innerJoin('instructions as i', 'i.id', 'v.instruction_id')
    .select([
      'i.id as instruction_id',
      'i.layer',
      'i.locked',
      'i.agent_type',
      'i.agent_id',
      'i.product_id',
      'i.campaign_id',
      'i.product_type',
      'v.items',
      'v.conflicts',
      'v.summary',
    ])
    .where('v.id', '=', id)
    .where('i.org_id', 'is not distinct from', orgId)
    .executeTakeFirstOrThrow(() => new Error(`There is no version ${id}`));
}

/** A stored layer with the version that it was read from. */
export interface Placed extends PromptBlock {
  readonly version_id: string | null;
}

/** The layers with one version in the place of whichever of its versions stands there. */
export function withVersion(
  blocks: readonly Placed[],
  layer: number,
  versions: ReadonlySet<string>,
  text: string,
): Placed[] {
  const subject = blocks.find((block) => block.layer === layer)?.subject ?? null;
  const isIts = (block: Placed) =>
    block.layer === layer && block.version_id !== null && versions.has(block.version_id);
  const at = blocks.findIndex(isIts);
  const rest = blocks.filter((block) => !isIts(block));
  if (text.trim() === '') return rest;
  const block: Placed = { layer, subject, title: titleOf(layer), text, version_id: null };
  if (at >= 0) return [...rest.slice(0, at), block, ...rest.slice(at)];
  const after = rest.findIndex((one) => one.layer > layer);
  return after < 0 ? [...rest, block] : [...rest.slice(0, after), block, ...rest.slice(after)];
}

export const versionsOf = async (trx: Trx, instructionId: string): Promise<ReadonlySet<string>> => {
  const rows = await trx
    .selectFrom('instruction_versions')
    .select('id')
    .where('instruction_id', '=', instructionId)
    .execute();
  return new Set(rows.map(({ id }) => id));
};

/** The tactics of a playbook, each as the version that it names left it. */
async function catalogOf(
  trx: Trx,
  rows: readonly { readonly knowledge_item_id: string; readonly version: number }[],
): Promise<PromptBlock[]> {
  if (rows.length === 0) return [];
  const found = await sql<{ id: string; item: Record<string, unknown> }>`
    select k.id, to_jsonb(k) || v.content as item
    from unnest(${rows.map((row) => row.knowledge_item_id)}::uuid[], ${rows.map((row) => row.version)}::integer[])
      with ordinality as named (id, version, place)
    join knowledge_items k on k.id = named.id
    join knowledge_versions v on v.item_id = named.id and v.version = named.version
    order by named.place`.execute(trx);
  const missing = rows.length - found.rows.length;
  if (missing > 0) throw new Error(`${missing} rows of the playbook name a version that is not there`);
  const text = found.rows
    .map(({ id, item }) => {
      const line = (name: string, label: string) =>
        typeof item[name] === 'string' && item[name] !== '' ? `${label}${item[name]}` : '';
      return [
        `## ${item.title}`,
        `Id: ${id}`,
        line('statement', '') || line('summary', ''),
        line('works_when', 'Works when: '),
        line('fails_when', 'Fails when: '),
        line('confidence', 'Confidence: '),
      ]
        .filter((one) => one !== '')
        .join('\n');
    })
    .join('\n\n');
  return [{ layer: 9, subject: 'shared_knowledge', title: 'What the platform knows about this', text }];
}

const noOrganization = '00000000-0000-0000-0000-000000000000';
const placedOf = (blocks: Awaited<ReturnType<typeof loadLayers>>): Placed[] =>
  blocks.map(({ layer, subject, title, text, version_id }) => ({ layer, subject, title, text, version_id }));

/**
 * The layers of the platform for a case of a suite, with a version in the place of its layer. A version that is of
 * another agent or of another type of product changes nothing for the case. `isPlaybook` says that playbooks are
 * compared: a side without a version then has none, and is not what is live.
 */
export async function platformLayers(
  trx: Trx,
  base: AgentTypeKey,
  productType: string | null,
  side: { readonly versionId: string | null; readonly comparedType: string | null },
): Promise<PromptBlock[]> {
  const layers = agentType(base).instruction_layers;
  const gets = (layer: number) => (layers as readonly number[]).includes(layer);
  let blocks = placedOf(
    await loadLayers(trx, {
      orgId: noOrganization,
      agentType: base,
      baseType: base,
      agentId: null,
      productId: null,
      campaignId: null,
      layers,
    }),
  );
  const version = side.versionId === null ? null : await readVersion(trx, null, side.versionId);
  if (version?.layer === 'platform' && (version.agent_type === null || version.agent_type === base)) {
    const versions = await versionsOf(trx, version.instruction_id);
    blocks = withVersion(blocks, version.locked ? 1 : 2, versions, textOf(version));
    if (version.locked) blocks = withVersion(blocks, 11, versions, closingTextOf(version));
  }
  if (!blocks.some(({ layer }) => layer === 1)) {
    throw new Error('The version leaves no safety layer, and no agent runs without one');
  }
  if (productType === null || !gets(3)) return blocks;

  const isCompared = side.comparedType === productType;
  const serves = isCompared
    ? side.versionId
    : ((
        await trx
          .selectFrom('playbook_versions')
          .select('instruction_version_id')
          .where('product_type', '=', productType)
          .where('state', '=', 'live')
          .executeTakeFirst()
      )?.instruction_version_id ?? null);
  if (serves === null) return blocks;
  const playbook = await playbookOfLayer({ trx }, serves);
  if (playbook === null) throw new Error(`The layer ${serves} belongs to no playbook`);
  const layer = await readVersion(trx, null, serves);
  return [...withVersion(blocks, 3, new Set(), textOf(layer)), ...(await catalogOf(trx, playbook.rows))];
}

const layerNumbers: Readonly<Record<string, number>> = { organization: 4, product: 5, campaign: 6, role: 7 };

/** The layers of an organization's own agent, with one of its versions in place. */
export async function ownLayers(
  trx: Trx,
  orgId: string,
  base: AgentTypeKey,
  own: OwnType | null,
  version: StoredVersion,
): Promise<PromptBlock[]> {
  const layer = layerNumbers[version.layer];
  if (layer === undefined) throw new Error(`${version.layer} is no layer of an organization`);
  const blocks = placedOf(
    await loadLayers(trx, {
      orgId,
      agentType: own === null ? base : 'custom',
      baseType: base,
      agentId: own?.id ?? null,
      productId: version.product_id,
      campaignId: version.campaign_id,
      layers: agentType(base).instruction_layers,
    }),
  );
  return withVersion(blocks, layer, await versionsOf(trx, version.instruction_id), textOf(version));
}
