/** A prompt put together: as a run that starts now would read it, or as one run did. Chapter 16 section 3. */
import { type LayerBlock, loadLayers } from '@superseo/agents';
import {
  type AgentTypeKey,
  agentType,
  type InstructionLayerNumber,
  instructionLayers,
} from '@superseo/api-contract/manifest/agents';
import { observabilityLevel } from '@superseo/api-contract/manifest/guardrails';
import { type OutputOf, refuse, type Wire } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/instruction';
import { sql } from 'kysely';
import type { ReadContext } from '../../../context.ts';
import {
  authorOf,
  belongsTo,
  conflictsOf,
  entryOf,
  entryOfNumber,
  type LayerRow,
  layerRows,
  namesFor,
  needCampaign,
  needOwnType,
  needProduct,
  showItem,
  subjectOf,
  tokensOf,
  type VersionRow,
  versionRows,
  writerOf,
} from '../../../domain/instructions/index.ts';
import { findOpenRun, levelsOf, takeOutsideOfText } from '../../../domain/runs/index.ts';

type Prompt = Wire<OutputOf<(typeof contracts)['operations']['instruction.get']>>;
type Block = Prompt['blocks'][number];
type Empty = Prompt['empty'][number];

interface Source {
  readonly version: VersionRow;
  readonly layer: LayerRow;
}

/** The versions behind the blocks, each with the layer that it is of. */
async function readSources(ctx: ReadContext, ids: readonly string[]) {
  const versions = ids.length === 0 ? [] : await versionRows(ctx, sql`v.id = any(${[...ids]}::uuid[])`);
  const layers =
    versions.length === 0
      ? []
      : await layerRows(ctx, sql`i.id = any(${versions.map((one) => one.instruction_id)}::uuid[])`);
  const named = await namesFor(ctx, versions);
  const sources = new Map<string, Source>();
  for (const version of versions) {
    const layer = layers.find(({ id }) => id === version.instruction_id);
    if (layer !== undefined) sources.set(version.id, { version, layer });
  }
  return { sources, named };
}
type Sources = Awaited<ReturnType<typeof readSources>>;

/** The tasks and the text that a run brings: the job, the reference data, text from outside. */
const comesWithRun = (layer: number): boolean => layer >= 8 && layer <= 10;

function blockOf(
  given: Pick<LayerBlock, 'layer' | 'text' | 'summary'> & { subject: Block['subject'] },
  source: Source | undefined,
  named: Sources['named'],
): Block {
  const entry = entryOfNumber(given.layer);
  const isOwn = source !== undefined && source.layer.org_id !== null;
  const left = isOwn
    ? conflictsOf(source.version).filter(
        ({ against }) => against === 'safety_layers' || against === 'rulebook',
      )
    : [];
  return {
    layer: entry.number,
    name: entry.name,
    subject: given.subject,
    locked: entry.locked,
    version:
      source === undefined
        ? null
        : {
            id: source.version.id,
            instruction_id: source.version.instruction_id,
            version: source.version.version,
            state: source.version.state,
            author: authorOf(source.version, named),
            since: source.version.made_current_at,
          },
    ...(source === undefined ? { product: null, campaign: null, agent: null } : belongsTo(source.layer)),
    tokens: tokensOf(given.text),
    summary: given.summary.trim() === '' ? null : given.summary,
    text: given.text,
    items: isOwn
      ? source.version.items
          .filter(({ id }) => !left.some(({ item_id }) => item_id === id))
          .map((item) => showItem(item, writerOf(source.version)))
      : [],
    left_out: left,
  };
}

const totals = (blocks: readonly Block[]): Prompt['tokens'] => {
  const sum = (of: (block: Block) => boolean) =>
    blocks.filter(of).reduce((total, { tokens }) => total + tokens, 0);
  const isOwn = ({ layer }: Block) =>
    ['organization', 'product', 'campaign', 'role'].includes(storedAs(layer));
  return {
    platform: sum((block) => !comesWithRun(block.layer) && !isOwn(block)),
    organization: sum(isOwn),
    run: sum(({ layer }) => comesWithRun(layer)),
    total: sum(() => true),
  };
};
const storedAs = (layer: number): string => entryOfNumber(layer).stored_as ?? '';

const layersOf = (base: AgentTypeKey, isOwnType: boolean): InstructionLayerNumber[] => {
  const numbers: readonly InstructionLayerNumber[] = agentType(base).instruction_layers;
  return instructionLayers
    .map(({ number }) => number)
    .filter((number) => numbers.includes(number) || (isOwnType && number === 7));
};

const emptyOf = (
  wanted: readonly InstructionLayerNumber[],
  blocks: readonly Block[],
  why: (layer: InstructionLayerNumber) => Empty['why'],
): Empty[] =>
  wanted
    .filter((number) => !blocks.some(({ layer }) => layer === number))
    .map((number) => {
      const { name, holds } = entryOfNumber(number);
      return { layer: number, name, holds, why: why(number) };
    });

export async function assembleNow(
  ctx: ReadContext,
  input: {
    agent_type?: AgentTypeKey | undefined;
    agent_id?: string | undefined;
    product_id?: string | undefined;
    campaign_id?: string | undefined;
  },
): Promise<Prompt> {
  const own = input.agent_id === undefined ? null : await needOwnType(ctx, input.agent_id);
  const base = own?.base ?? (input.agent_type as AgentTypeKey);
  const campaign = input.campaign_id === undefined ? null : await needCampaign(ctx, input.campaign_id);
  const named = input.product_id ?? campaign?.product_id ?? ctx.productId;
  const product = named === null ? null : await needProduct(ctx, named);
  if (campaign !== null && campaign.product_id !== product?.id) {
    throw refuse.invalid('campaign_id', 'The campaign is of another product.');
  }
  const wanted = layersOf(base, own !== null);
  // The same function that puts a run's prompt together, so that what is shown is what is read.
  const loaded = await loadLayers(ctx.trx, {
    orgId: ctx.orgId,
    agentType: own === null ? base : 'custom',
    baseType: base,
    agentId: own?.id ?? null,
    productId: product?.id ?? null,
    campaignId: campaign?.id ?? null,
    layers: wanted,
  });
  const { sources, named: names } = await readSources(
    ctx,
    loaded.flatMap(({ version_id }) => version_id ?? []),
  );
  const blocks = loaded.map((block) =>
    blockOf(
      { ...block, subject: block.subject as Block['subject'] },
      sources.get(block.version_id ?? ''),
      names,
    ),
  );
  return {
    agent: {
      type: own === null ? base : 'custom',
      id: own?.id ?? null,
      name: own?.name ?? agentType(base).name,
    },
    product: product === null ? null : { id: product.id, name: product.name },
    campaign: campaign === null ? null : { id: campaign.id, name: campaign.name },
    run_id: null,
    is_whole: true,
    blocks,
    empty: emptyOf(wanted, blocks, (layer) =>
      comesWithRun(layer)
        ? 'comes_with_the_run'
        : product === null && (layer === 3 || layer === 5)
          ? 'no_product'
          : campaign === null && layer === 6
            ? 'no_campaign'
            : 'not_written',
    ),
    tokens: totals(blocks),
  };
}

const textIn = (content: unknown, field: string): string => {
  const value = (content as Readonly<Record<string, unknown>> | null)?.[field];
  return typeof value === 'string' ? value : '';
};

export async function assembleRun(ctx: ReadContext, runId: string): Promise<Prompt> {
  await findOpenRun(ctx, runId);
  const run = await ctx.trx
    .selectFrom('runs as r')
    .leftJoin('agents as a', (join) =>
      join.onRef('a.org_id', '=', 'r.org_id').onRef('a.id', '=', 'r.agent_id'),
    )
    .leftJoin('products as p', (join) =>
      join.onRef('p.org_id', '=', 'r.org_id').onRef('p.id', '=', 'r.product_id'),
    )
    .select([
      'r.agent_type',
      'r.agent_id',
      'r.instruction_version_ids',
      'r.product_id',
      'a.name as agent_name',
      'a.agent_type as base_type',
      'p.name as product_name',
    ])
    .where('r.org_id', '=', ctx.orgId)
    .where('r.id', '=', runId)
    .executeTakeFirstOrThrow();
  const isOwnType = run.agent_type === 'custom';
  const base = ((isOwnType ? run.base_type : run.agent_type) ?? 'researcher') as AgentTypeKey;
  const wanted = layersOf(base, isOwnType);
  const { sources, named } = await readSources(ctx, run.instruction_version_ids);
  const pieces = await ctx.trx
    .selectFrom('run_content')
    .select(['kind', 'layer', 'subject', 'content'])
    .where('org_id', '=', ctx.orgId)
    .where('run_id', '=', runId)
    .where('step_id', 'is', null)
    .where('is_shadow', '=', false)
    .where('layer', 'is not', null)
    .orderBy('layer')
    .orderBy('seq')
    .execute();
  const levels = await levelsOf(ctx);
  // What a run brought is its trace, which shows from the level Summaries on.
  const showsRun = observabilityLevel(levels('run_trace')).rank >= observabilityLevel('summaries').rank;

  const blocks: Block[] = [];
  const isWhole = pieces.length > 0;
  if (isWhole) {
    for (const piece of pieces) {
      const layer = piece.layer as InstructionLayerNumber;
      if (comesWithRun(layer) && !showsRun) continue;
      const raw = textIn(piece.content, 'text');
      const { value: text, outside } = takeOutsideOfText(raw);
      for (const quoted of outside) ctx.outside(quoted);
      if (piece.kind === 'outside_text') {
        const from = textIn(piece.content, 'from');
        const source = textIn(piece.content, 'source');
        if (outside.length === 0) {
          ctx.outside({ from, source, read_at: textIn(piece.content, 'read_at'), text: raw });
        }
        // Its place in the prompt is shown, and its words stay outside of ours.
        blocks.push({
          ...blockOf(
            { layer, subject: null, summary: '', text: `[Text from outside: ${from}, ${source}]` },
            undefined,
            named,
          ),
          tokens: tokensOf(raw),
        });
        continue;
      }
      blocks.push(
        blockOf(
          {
            layer,
            subject: piece.subject as Block['subject'],
            text,
            summary: textIn(piece.content, 'summary'),
          },
          sources.get(textIn(piece.content, 'version_id')),
          named,
        ),
      );
    }
  } else {
    // Its versions outlive its content.
    for (const id of run.instruction_version_ids) {
      const source = sources.get(id);
      if (source === undefined) continue;
      blocks.push(
        blockOf(
          {
            layer: entryOf(source.layer).number,
            subject: subjectOf(source.layer),
            text: source.version.items.map(({ text }) => `- ${text}`).join('\n'),
            summary: source.version.summary,
          },
          source,
          named,
        ),
      );
    }
    blocks.sort((a, b) => a.layer - b.layer);
  }
  const campaign = [...sources.values()].find(({ layer }) => layer.campaign_id !== null)?.layer;
  return {
    agent: {
      type: isOwnType ? 'custom' : base,
      id: isOwnType ? run.agent_id : null,
      name: isOwnType ? (run.agent_name ?? 'An own agent') : agentType(base).name,
    },
    product: run.product_id === null ? null : { id: run.product_id, name: run.product_name ?? '' },
    campaign: campaign === undefined ? null : belongsTo(campaign).campaign,
    run_id: runId,
    is_whole: isWhole,
    blocks,
    empty: emptyOf(wanted, blocks, (layer) =>
      comesWithRun(layer) && !showsRun
        ? 'hidden_by_level'
        : !isWhole && (comesWithRun(layer) || layer === 11)
          ? 'not_kept'
          : 'not_written',
    ),
    tokens: totals(blocks),
  };
}
