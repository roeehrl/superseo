/**
 * The stored layers of a prompt: 1 to 7 and 11 of chapter 22 section 1.3. Read when a run starts, so a change
 * that is made current later touches no run that is under way (16 section 8).
 */
import { type InstructionLayerNumber, instructionLayers } from '@superseo/api-contract/manifest/agents';
import type { ObservabilitySubject } from '@superseo/api-contract/manifest/guardrails';
import type { Trx } from '@superseo/db';
import { z } from 'zod';
import type { AgentKey } from '../define.ts';

/** One short rule of a version: `instruction_versions.items`. */
export const instructionItemSchema = z.looseObject({
  id: z.string(),
  version: z.int().positive().default(1),
  text: z.string(),
  /** Where it came from: a person, a lesson, the platform. */
  source: z.unknown().optional(),
});
export type InstructionItem = z.infer<typeof instructionItemSchema>;

/** One finding of the conflict check: `instruction_versions.conflicts`. */
export const instructionConflictSchema = z.looseObject({
  item_id: z.string(),
  against: z.enum(['safety_layers', 'rulebook']),
});

export interface LayerBlock {
  readonly layer: InstructionLayerNumber;
  /** Whose it is, for the observability level. Null: the organization's own, always shown. */
  readonly subject: ObservabilitySubject | null;
  readonly title: string;
  readonly text: string;
  /** The version it was read from. */
  readonly version_id: string | null;
  readonly summary: string;
}

export interface WhoseLayers {
  readonly orgId: string;
  readonly agentType: AgentKey;
  /** The type whose base an own subagent type stands on. */
  readonly baseType: Exclude<AgentKey, 'custom'>;
  readonly agentId: string | null;
  readonly productId: string | null;
  readonly campaignId: string | null;
  readonly layers: readonly InstructionLayerNumber[];
}

const titles = new Map(instructionLayers.map((layer) => [layer.number as number, layer.name as string]));
export const titleOf = (layer: number): string => titles.get(layer) ?? '';

const listOf = (items: readonly InstructionItem[]): string => items.map(({ text }) => `- ${text}`).join('\n');

/** What a version says, as the database has it. */
export interface VersionRow {
  readonly locked: boolean;
  readonly items: unknown;
  readonly conflicts: unknown;
  readonly summary: string;
}

interface Row extends VersionRow {
  readonly layer: string;
  readonly agent_type: string | null;
  readonly agent_id: string | null;
  readonly version_id: string;
}

/** An item that the conflict check found against a locked rule or the rulebook is left out. */
function itemsOf(row: VersionRow): InstructionItem[] {
  const items = z.array(instructionItemSchema).parse(row.items);
  if (row.locked) return items;
  const conflicts = z.array(z.unknown()).parse(row.conflicts);
  const against = new Set(
    conflicts.flatMap((entry) => {
      const conflict = instructionConflictSchema.safeParse(entry);
      return conflict.success &&
        (conflict.data.against === 'safety_layers' || conflict.data.against === 'rulebook')
        ? [conflict.data.item_id]
        : [];
    }),
  );
  return items.filter(({ id }) => !against.has(id));
}

/** The text of a version in its own layer. */
export const textOf = (row: VersionRow): string => listOf(itemsOf(row));

/** Layer 1 again, in short: the summary that was written and reviewed with the version. */
export const closingTextOf = (row: VersionRow): string =>
  row.summary.trim() === '' ? textOf(row) : row.summary;

/**
 * The blocks of the layers that this agent gets, in the order it reads them. Throws where the platform has no
 * safety layer: no agent runs without one.
 */
export async function loadLayers(trx: Trx, whose: WhoseLayers): Promise<LayerBlock[]> {
  const { orgId, agentType, baseType, agentId, productId, campaignId } = whose;
  const product =
    productId === null
      ? undefined
      : await trx
          .selectFrom('products')
          .select('type')
          .where('org_id', '=', orgId)
          .where('id', '=', productId)
          .executeTakeFirst();
  const rows: Row[] = await trx
    .selectFrom('instructions as i')
    .innerJoin('instruction_versions as v', 'v.id', 'i.current_version_id')
    .select([
      'i.layer',
      'i.locked',
      'i.agent_type',
      'i.agent_id',
      'v.id as version_id',
      'v.items',
      'v.conflicts',
      'v.summary',
    ])
    .where((eb) => eb.or([eb('i.org_id', 'is', null), eb('i.org_id', '=', orgId)]))
    .where((eb) =>
      eb.or([
        eb.and([
          eb('i.layer', '=', 'platform'),
          eb.or([eb('i.agent_type', 'is', null), eb('i.agent_type', '=', baseType)]),
        ]),
        eb.and([eb('i.layer', '=', 'playbook'), eb('i.product_type', '=', product?.type ?? '')]),
        eb('i.layer', '=', 'organization'),
        ...(productId === null
          ? []
          : [eb.and([eb('i.layer', '=', 'product'), eb('i.product_id', '=', productId)])]),
        ...(campaignId === null
          ? []
          : [eb.and([eb('i.layer', '=', 'campaign'), eb('i.campaign_id', '=', campaignId)])]),
        // An own subagent type has a role layer of its own, and none of the type it was built from.
        eb.and([
          eb('i.layer', '=', 'role'),
          agentType === 'custom'
            ? eb('i.agent_id', '=', agentId)
            : eb.and([eb('i.agent_type', '=', agentType), eb('i.agent_id', 'is', null)]),
          eb.or([
            eb('i.product_id', 'is', null),
            ...(productId === null ? [] : [eb('i.product_id', '=', productId)]),
          ]),
        ]),
      ]),
    )
    // What holds for every agent, or for the whole organization, comes before what narrows it.
    .orderBy('i.agent_type', (order) => order.asc().nullsFirst())
    .orderBy('i.product_id', (order) => order.asc().nullsFirst())
    .orderBy('i.id')
    .execute();

  const wanted = new Set<number>(whose.layers);
  // Its role layer is what an own type is made of, whether or not the base set reads one.
  if (agentType === 'custom') wanted.add(7);
  const blocks: LayerBlock[] = [];
  const add = (
    layer: InstructionLayerNumber,
    subject: ObservabilitySubject | null,
    from: readonly Row[],
    text: (row: Row) => string = textOf,
  ) => {
    if (!wanted.has(layer)) return;
    for (const row of from) {
      const written = text(row);
      if (written.trim() === '') continue;
      const { version_id, summary } = row;
      blocks.push({ layer, subject, title: titleOf(layer), text: written, version_id, summary });
    }
  };
  const of = (layer: string, locked = false) =>
    rows.filter((row) => row.layer === layer && row.locked === locked);
  const safety = of('platform', true);
  if (safety.every((row) => itemsOf(row).length === 0)) {
    throw new Error('The platform has no current safety layer, and no agent runs without one');
  }
  add(1, 'safety_layers', safety);
  add(2, 'base_instructions', of('platform'));
  add(3, 'playbooks', of('playbook'));
  add(4, null, of('organization'));
  add(5, null, of('product'));
  add(6, null, of('campaign'));
  add(7, null, of('role'));
  add(11, 'safety_layers', safety, closingTextOf);
  return blocks;
}
