import { agentType } from '@superseo/api-contract/manifest/agents';
import { type AdminInput, refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/admin/research';
import type { JobToQueue } from '@superseo/api-contract/ports';
import type { ReadContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import { findItem } from '../../domain/knowledge/index.ts';
import { dollars } from '../../domain/samples/index.ts';

type Asked = AdminInput<'research.run_start'>;

interface Run {
  readonly kind: Asked['kind'];
  /** What it reads about, in words. */
  readonly about: string;
  readonly item: { readonly id: string; readonly title: string } | null;
  readonly pair: { readonly product_type: string; readonly surface: string } | null;
}

const plain = (key: string): string => key.replaceAll('_', ' ');

/** What a run would be about. It refuses what the kind of run cannot take. */
async function readRun(ctx: ReadContext, input: Asked): Promise<Run> {
  const { kind, product_type, surface, knowledge_item_id } = input;
  if (kind === 'scan') {
    if (knowledge_item_id !== undefined) {
      throw refuse.invalid(
        'knowledge_item_id',
        'A scan looks for what is new. To read one item again, verify it.',
      );
    }
    if (product_type === undefined)
      throw refuse.invalid('product_type', 'Name the product type to scan for.');
    if (surface === undefined) throw refuse.invalid('surface', 'Name the surface to scan.');
    return {
      kind,
      about: `${plain(product_type)}, ${plain(surface)}`,
      item: null,
      pair: { product_type, surface },
    };
  }
  if (product_type !== undefined || surface !== undefined) {
    throw refuse.invalid(
      product_type === undefined ? 'surface' : 'product_type',
      `A ${kind} is about one item. Only a scan is about a product type and a surface.`,
    );
  }
  if (knowledge_item_id === undefined) {
    throw refuse.invalid('knowledge_item_id', `Name the item to ${kind}.`);
  }
  const { id, title, state, kind: itemKind } = await findItem(ctx, knowledge_item_id);
  if (state === 'retired') {
    throw refuse.state(
      'retired',
      'Nothing rests on it any more, so its sources are not read again.',
      'knowledge.get',
    );
  }
  if (kind === 'watch' && itemKind !== 'dated_change') {
    throw refuse.invalid('knowledge_item_id', 'Only a dated change is watched. Verify this item instead.');
  }
  return { kind, about: title, item: { id, title }, pair: null };
}

const does: Readonly<Record<Asked['kind'], (about: string) => string>> = {
  scan: (about) => `A Scan would start: a Researcher looks for what is new for ${about}`,
  verify: (about) => `A Verify would start: a Researcher reads the sources of "${about}" again`,
  watch: (about) => `A Watch would start: a Researcher looks whether "${about}" moved or happened`,
};

/** A run of the platform names no organization, and a run by hand takes the place of one that waits for the same. */
function jobOf({ kind, item, pair }: Run, runId: string | null): JobToQueue {
  if (pair !== null) {
    return {
      kind: 'research.scan',
      payload: { ...pair, origin_run_id: runId },
      key: `research.scan:${pair.product_type}:${pair.surface}`,
    };
  }
  const id = item?.id;
  return kind === 'watch'
    ? { kind: 'research.watch', payload: { knowledge_item_id: id }, key: `research.watch:${id}` }
    : { kind: 'research.verify', payload: { knowledge_item_id: id }, key: `research.verify:${id}` };
}

export default adminRoutes(contracts, {
  'research.run_start': {
    async would(ctx, input) {
      const { kind, about } = await readRun(ctx, input);
      const { budget_micros } = agentType('researcher').budget;
      return {
        what: `${does[kind](about)}. It spends the platform's own model budget, and stops at ${dollars(budget_micros)}. What it finds joins the queue as proposals.`,
        cost_micros: budget_micros,
      };
    },
    async run(ctx, input) {
      const run = await readRun(ctx, input);
      const runId = run.kind === 'scan' ? ctx.ids.next() : null;
      await ctx.enqueue(jobOf(run, runId));
      ctx.record(
        run.item === null
          ? { kind: 'research_run', id: runId ?? '', name: `Scan, ${run.about}` }
          : { kind: 'knowledge_item', id: run.item.id, name: run.item.title },
      );
      ctx.audit({ details: { run: run.kind, ...run.pair } });
      return {
        kind: run.kind,
        about: run.about,
        run_id: runId,
        knowledge_item_id: run.item?.id ?? null,
        queued_at: ctx.now,
      };
    },
  },
});
