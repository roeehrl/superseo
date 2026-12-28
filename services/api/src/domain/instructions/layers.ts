/** Which layer is meant, whose it is, and what it is called. Chapter 16 section 3, chapter 22 section 1.3. */
import {
  type AgentTypeKey,
  agentType,
  type InstructionLayerNumber,
  instructionLayers,
} from '@superseo/api-contract/manifest/agents';
import type { ObservabilitySubject } from '@superseo/api-contract/manifest/guardrails';
import { refuse } from '@superseo/api-contract/ops';
import type { OwnLayer } from '@superseo/api-contract/ops/main/instruction';
import { type RawBuilder, sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';

export type LayerEntry = (typeof instructionLayers)[number];

export interface LayerRow {
  readonly id: string;
  readonly org_id: string | null;
  readonly layer: string;
  readonly locked: boolean;
  readonly agent_type: AgentTypeKey | null;
  readonly agent_id: string | null;
  readonly agent_name: string | null;
  readonly product_type: string | null;
  readonly product_id: string | null;
  readonly product_name: string | null;
  readonly campaign_id: string | null;
  readonly campaign_name: string | null;
  /** The product of the campaign, for the scope of an agent. */
  readonly campaign_product_id: string | null;
  readonly current_version_id: string | null;
}

/** Stored layers that a condition on `i` holds: the organization's own, and the platform's with `org_id` null. */
export async function layerRows(ctx: ReadContext, where: RawBuilder<unknown>): Promise<LayerRow[]> {
  const { rows } = await sql<LayerRow>`
    select i.id, i.org_id, i.layer, i.locked, i.agent_type, i.agent_id, a.name as agent_name, i.product_type,
      i.product_id, p.name as product_name, i.campaign_id, c.name as campaign_name,
      c.product_id as campaign_product_id, i.current_version_id
    from instructions i
    left join agents a on a.org_id = i.org_id and a.id = i.agent_id
    left join products p on p.org_id = i.org_id and p.id = i.product_id
    left join campaigns c on c.org_id = i.org_id and c.id = i.campaign_id
    where (i.org_id = ${ctx.orgId} or i.org_id is null) and ${where}
    order by i.layer, i.agent_type nulls first, a.name nulls first, p.name nulls first, c.name, i.id`.execute(
    ctx.trx,
  );
  return rows;
}

/** The one product that a layer is about. */
export const productOf = (row: Pick<LayerRow, 'product_id' | 'campaign_product_id'>): string | null =>
  row.product_id ?? row.campaign_product_id;

/** A layer that the caller may see. Another organization's is not found. */
export async function findLayer(ctx: ReadContext, id: string): Promise<LayerRow> {
  const [row] = await layerRows(ctx, sql`i.id = ${id}::uuid`);
  if (row === undefined) throw refuse.notFound('layer');
  ctx.inScope(productOf(row));
  return row;
}

/** Layer 1 is also layer 11, in short: a stored locked layer is number 1. */
export const entryOf = (row: Pick<LayerRow, 'layer' | 'locked'>): LayerEntry =>
  instructionLayers.find(({ stored_as, locked }) => stored_as === row.layer && locked === row.locked) ??
  instructionLayers[0];
export const entryOfNumber = (number: InstructionLayerNumber | number): LayerEntry =>
  instructionLayers.find((entry) => entry.number === number) ?? instructionLayers[0];

/** Whose text it is, for the observability level. Null: the organization's own. */
export const subjectOf = (
  row: Pick<LayerRow, 'layer' | 'locked'>,
): Extract<ObservabilitySubject, 'safety_layers' | 'base_instructions' | 'playbooks'> | null =>
  row.locked
    ? 'safety_layers'
    : row.layer === 'platform'
      ? 'base_instructions'
      : row.layer === 'playbook'
        ? 'playbooks'
        : null;

/** What the answers say of whom it is for. */
export const belongsTo = (row: LayerRow) => ({
  product: row.product_id === null ? null : { id: row.product_id, name: row.product_name ?? '' },
  campaign: row.campaign_id === null ? null : { id: row.campaign_id, name: row.campaign_name ?? '' },
  agent:
    row.agent_id !== null
      ? { type: 'custom' as const, id: row.agent_id, name: row.agent_name ?? '' }
      : row.agent_type !== null
        ? { type: row.agent_type, id: null, name: agentType(row.agent_type).name }
        : null,
});

/** The number of the role layer in the order that an agent reads. */
const roleLayer = 7;
/** Whether a type of the platform reads the role layer: each spec of chapter 22 says which layers its agent gets. */
export const readsRoleLayer = (type: AgentTypeKey): boolean =>
  (agentType(type).instruction_layers as readonly number[]).includes(roleLayer);

/** Its name for the audit log and a refusal: "Role layer of Drafter". */
export function layerName(row: LayerRow): string {
  const { product, campaign, agent } = belongsTo(row);
  const of = [agent?.name, campaign?.name, product?.name].filter((name) => name !== undefined);
  return `${entryOf(row).name}${of.length === 0 ? '' : ` of ${of.join(', ')}`}`;
}

/** The columns by which one layer of an organization is one row. */
export interface LayerKey {
  readonly layer: OwnLayer;
  readonly product_id: string | null;
  readonly campaign_id: string | null;
  readonly agent_type: AgentTypeKey | null;
  readonly agent_id: string | null;
}
export interface NamedLayer {
  readonly layer: OwnLayer;
  readonly product_id?: string | null | undefined;
  readonly campaign_id?: string | null | undefined;
  readonly agent_type?: AgentTypeKey | null | undefined;
  readonly agent_id?: string | null | undefined;
}

const needed: Readonly<Record<OwnLayer, string>> = {
  organization: 'The layer of the organization is one, for all of its products.',
  product: 'Name the product by `product_id`.',
  campaign: 'Name the campaign by `campaign_id`.',
  role: 'Name one type by `agent_type`, or one of your own by `agent_id`.',
};

/** Checks that what is named makes one layer, is there, and may be changed by this caller. */
export async function layerKey(ctx: ReadContext, named: NamedLayer): Promise<LayerKey> {
  const { layer } = named;
  // A platform agent of one product has its product filled in, which says nothing of what it meant.
  const givenProduct = named.product_id ?? null;
  const key: LayerKey = {
    layer,
    product_id: layer === 'product' || layer === 'role' ? givenProduct : null,
    campaign_id: named.campaign_id ?? null,
    agent_type: named.agent_type ?? null,
    agent_id: named.agent_id ?? null,
  };
  const wrong = (field: string) => refuse.invalid(field, needed[layer]);
  if (layer !== 'campaign' && key.campaign_id !== null) throw wrong('campaign_id');
  if (layer !== 'role' && key.agent_type !== null) throw wrong('agent_type');
  if (layer !== 'role' && key.agent_id !== null) throw wrong('agent_id');
  if (layer === 'organization') {
    if (givenProduct !== null && ctx.productId === null) throw wrong('product_id');
    ctx.inScope(null);
  }
  if (layer === 'product' && key.product_id === null) throw wrong('product_id');
  if (key.product_id !== null) await needProduct(ctx, key.product_id);
  if (layer === 'campaign') {
    if (key.campaign_id === null) throw wrong('campaign_id');
    const campaign = await needCampaign(ctx, key.campaign_id);
    if (givenProduct !== null && givenProduct !== campaign.product_id) {
      throw refuse.invalid('product_id', 'The campaign is of another product.');
    }
  }
  if (layer === 'role') {
    if ((key.agent_type === null) === (key.agent_id === null)) throw wrong('agent_type');
    if (key.agent_id !== null) await needOwnType(ctx, key.agent_id);
    // A rule kept where no run reads it would change nothing and say that it did.
    if (key.agent_type !== null && !readsRoleLayer(key.agent_type)) {
      const { name } = agentType(key.agent_type);
      throw refuse.invalid(
        'agent_type',
        `The ${name} reads no role layer. What it should do differently goes into a layer that it reads: the organization's, the product's or the campaign's.`,
      );
    }
  }
  return key;
}

export async function needProduct(ctx: ReadContext, id: string) {
  const product = await ctx.trx
    .selectFrom('products')
    .select(['id', 'name', 'type'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (product === undefined) throw refuse.notFound('product');
  ctx.inScope(product.id);
  return product;
}

export async function needCampaign(ctx: ReadContext, id: string) {
  const campaign = await ctx.trx
    .selectFrom('campaigns')
    .select(['id', 'name', 'product_id'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (campaign === undefined) throw refuse.notFound('campaign');
  ctx.inScope(campaign.product_id);
  return campaign;
}

/** An own subagent type, with the platform's type that it stands on. */
export async function needOwnType(ctx: ReadContext, id: string) {
  const agent = await ctx.trx
    .selectFrom('agents')
    .select(['id', 'name', 'kind', 'agent_type', 'removed_at'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (agent === undefined) throw refuse.notFound('subagent type');
  if (agent.kind !== 'custom') {
    throw refuse.invalid('agent_id', 'Name the Orchestrator and the supervisors by `agent_type`.');
  }
  if (agent.removed_at !== null)
    throw refuse.state('removed', 'It starts no run any more.', 'agent.type_save');
  return { id: agent.id, name: agent.name ?? '', base: (agent.agent_type ?? 'researcher') as AgentTypeKey };
}

export const keyIs = (key: LayerKey) => sql`i.org_id is not null and i.layer = ${key.layer}
  and i.product_id is not distinct from ${key.product_id}::uuid
  and i.campaign_id is not distinct from ${key.campaign_id}::uuid
  and i.agent_type is not distinct from ${key.agent_type}
  and i.agent_id is not distinct from ${key.agent_id}::uuid`;

/** The row of a layer, made where nobody has written it, and held until the transaction ends. */
export async function openLayer(ctx: WriteContext, key: LayerKey): Promise<LayerRow> {
  await ctx.trx
    .insertInto('instructions')
    .values({ id: ctx.ids.next(), org_id: ctx.orgId, ...key, created_at: ctx.now })
    .onConflict((conflict) => conflict.constraint('instructions_one_key').doNothing())
    .execute();
  const [found] = await layerRows(ctx, keyIs(key));
  if (found === undefined) throw new Error('A layer that was just made is not there');
  return holdLayer(ctx, found.id);
}

/** Two saves of one layer wait for each other here, so that each gets a number of its own. */
export async function holdLayer(ctx: WriteContext, id: string): Promise<LayerRow> {
  await sql`select 1 from instructions where org_id = ${ctx.orgId} and id = ${id} for update`.execute(
    ctx.trx,
  );
  return findLayer(ctx, id);
}
