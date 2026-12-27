/** The layers of an organization, a prompt as an agent reads it, and the versions of one layer. 18b section 2.4. */
import { type AgentTypeKey, agentType, agentTypeKeys } from '@superseo/api-contract/manifest/agents';
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/instruction';
import { sql } from 'kysely';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  describeBench,
  emptyLayer,
  findLayer,
  layerRows,
  needCampaign,
  needOwnType,
  needProduct,
  readsRoleLayer,
  type ShownLayer,
  showLayers,
  showVersions,
  versionRows,
} from '../../../domain/instructions/index.ts';
import { readCursor, toPage } from '../../../page.ts';
import { assembleNow, assembleRun } from './prompt.ts';

const byName = (a: { name: unknown } | null, b: { name: unknown } | null): number =>
  String(a?.name ?? '').localeCompare(String(b?.name ?? ''));

/** Within a layer: what holds for all before what narrows it, then by name. */
const inOrder = (a: ShownLayer, b: ShownLayer): number =>
  a.layer - b.layer ||
  typePlace(a) - typePlace(b) ||
  byName(a.agent, b.agent) ||
  Number(a.product !== null) - Number(b.product !== null) ||
  byName(a.product, b.product) ||
  byName(a.campaign, b.campaign);
const typePlace = ({ agent }: ShownLayer): number =>
  agent === null ? -1 : agent.type === 'custom' ? agentTypeKeys.length : agentTypeKeys.indexOf(agent.type);

async function ownTypes(ctx: ReadContext) {
  return ctx.trx
    .selectFrom('agents')
    .select(['id', 'name', 'agent_type'])
    .where('org_id', '=', ctx.orgId)
    .where('kind', '=', 'custom')
    .where('removed_at', 'is', null)
    .orderBy('name')
    .execute();
}

export default mainPart(contracts, {
  'instruction.list': {
    async run(ctx, input) {
      if (input.agent_type !== undefined && input.agent_id !== undefined) {
        throw refuse.invalid('agent_id', 'Name one type by `agent_type`, or one of your own by `agent_id`.');
      }
      const own = input.agent_id === undefined ? null : await needOwnType(ctx, input.agent_id);
      const campaign = input.campaign_id === undefined ? null : await needCampaign(ctx, input.campaign_id);
      const named = input.product_id ?? campaign?.product_id ?? ctx.productId;
      const product = named === null ? null : await needProduct(ctx, named);
      if (campaign !== null && campaign.product_id !== product?.id) {
        throw refuse.invalid('campaign_id', 'The campaign is of another product.');
      }
      const base: AgentTypeKey | null = own?.base ?? input.agent_type ?? null;
      const reads = base === null ? null : new Set<number>(agentType(base).instruction_layers);
      if (own !== null) reads?.add(7);

      const rows = await layerRows(
        ctx,
        sql`(i.layer <> 'platform' or ${base}::text is null or i.agent_type is null or i.agent_type = ${base})
          and (i.layer <> 'role' or (${base}::text is null and ${own?.id ?? null}::uuid is null)
            or ${own === null ? sql`i.agent_type = ${base} and i.agent_id is null` : sql`i.agent_id = ${own.id}::uuid`})
          and (${product?.id ?? null}::uuid is null or (
            (i.layer <> 'playbook' or i.product_type = ${product?.type ?? null})
            and coalesce(i.product_id, c.product_id, ${product?.id ?? null}::uuid) = ${product?.id ?? null}::uuid))
          and (${campaign?.id ?? null}::uuid is null or i.campaign_id is null
            or i.campaign_id = ${campaign?.id ?? null}::uuid)
          and (a.id is null or a.removed_at is null)`,
      );
      const stored = (await showLayers(ctx, rows)).filter(
        // The platform's layer that nobody made current yet is nothing to an organization.
        (layer) => !layer.is_platform || layer.current !== null,
      );
      const isThere = (layer: ShownLayer) =>
        stored.some(
          (one) =>
            one.layer === layer.layer &&
            one.product?.id === layer.product?.id &&
            one.campaign?.id === layer.campaign?.id &&
            one.agent?.id === layer.agent?.id &&
            one.agent?.type === layer.agent?.type,
        );
      const products =
        product !== null
          ? [product]
          : await ctx.trx
              .selectFrom('products')
              .select(['id', 'name'])
              .where('org_id', '=', ctx.orgId)
              .orderBy('name')
              .execute();
      const roles: ShownLayer['agent'][] =
        own !== null
          ? [{ type: 'custom', id: own.id, name: own.name }]
          : (input.agent_type === undefined ? agentTypeKeys : [input.agent_type])
              .filter(readsRoleLayer)
              .map((type) => ({ type, id: null, name: agentType(type).name }));
      if (own === null && input.agent_type === undefined) {
        roles.push(
          ...(await ownTypes(ctx)).map(({ id, name }) => ({ type: 'custom' as const, id, name: name ?? '' })),
        );
      }
      const empty = [
        emptyLayer('organization'),
        ...products.map(({ id, name }) => emptyLayer('product', { product: { id, name } })),
        ...(campaign === null
          ? []
          : [emptyLayer('campaign', { campaign: { id: campaign.id, name: campaign.name } })]),
        ...roles.map((agent) => emptyLayer('role', { agent })),
      ].filter((layer) => !isThere(layer));
      return {
        items: [...stored, ...empty].filter(({ layer }) => reads === null || reads.has(layer)).sort(inOrder),
      };
    },
  },

  'instruction.get': {
    async run(ctx, input) {
      if (input.run_id !== undefined) {
        const others = ['agent_type', 'agent_id', 'product_id', 'campaign_id'] as const;
        const other = others.find((field) => input[field] !== undefined);
        // An agent of one product has that product filled in.
        if (other !== undefined && !(other === 'product_id' && ctx.productId !== null)) {
          throw refuse.invalid(other, 'A run has its own role, product and campaign. Name the run alone.');
        }
        return assembleRun(ctx, input.run_id);
      }
      if ((input.agent_type === undefined) === (input.agent_id === undefined)) {
        throw refuse.invalid(
          'agent_type',
          'Name one role by `agent_type`, or one of your own types by `agent_id`. Or a run by `run_id`.',
        );
      }
      return assembleNow(ctx, input);
    },
  },

  'instruction.version_list': {
    async run(ctx, { instruction_id, cursor, limit }) {
      const layer = await findLayer(ctx, instruction_id);
      const versions = await versionRows(ctx, sql`v.instruction_id = ${layer.id}::uuid`);
      const [shownLayer] = await showLayers(ctx, [layer]);
      // The platform's layer that no run ever read is not there for an organization.
      if (shownLayer === undefined || (layer.org_id === null && versions.length === 0)) {
        throw refuse.notFound('layer');
      }
      const after = readCursor(cursor);
      const rest =
        after === undefined ? versions : versions.filter(({ version }) => version < Number(after[1]));
      const page = toPage(
        rest.slice(0, limit + 1),
        limit,
        (row) => [row.created_at, String(row.version)],
        (row) => row,
      );
      return {
        ...page,
        items: await showVersions(ctx, layer, page.items, versions),
        layer: shownLayer,
        test_bench: layer.org_id === null ? null : await describeBench(ctx, layer),
      };
    },
  },
});
