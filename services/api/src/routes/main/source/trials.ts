/** Trials of coding agents with the product. Chapter 10 sections 4.5 and 5.6. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/source';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  checkCommandOf,
  findSource,
  installInstruction,
  mustBeThere,
  repositoryAddress,
  showProduct,
  showTrials,
  type Trial,
  type TrialKind,
  trialAgent,
  trialEstimate,
  trialMostMicros,
  trialStateInSql,
  workOn,
} from '../../../domain/sources/index.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

interface Wanted {
  readonly product_id: string;
  readonly agent: string;
  readonly kind: TrialKind;
  readonly source_id?: string | undefined;
  readonly task?: string | undefined;
  readonly check_command?: string | undefined;
}

/** The public documentation of a product: its documents, or else its repository, or else its site. */
async function documentationOf(ctx: ReadContext, wanted: Wanted): Promise<string> {
  const addressOf = (source: { url: string | null; repository: string | null }) =>
    source.repository === null ? source.url : repositoryAddress(source.repository);
  if (wanted.source_id !== undefined) {
    const source = await findSource(ctx, wanted.source_id);
    if (source.product_id !== wanted.product_id) {
      throw refuse.invalid('source_id', 'A source of the same product.');
    }
    mustBeThere(source);
    const address = source.kind === 'store_listing' ? null : addressOf(source);
    if (address === null) throw refuse.invalid('source_id', 'Documentation that is public on the web.');
    return address;
  }
  const sources = await ctx.trx
    .selectFrom('product_sources')
    .select(['kind', 'url', 'repository'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', wanted.product_id)
    .where('kind', 'in', ['documents', 'repository', 'site'])
    .where('removed_at', 'is', null)
    .where((eb) => eb.or([eb('url', 'is not', null), eb('repository', 'is not', null)]))
    // The order of the alphabet is the order that is wanted.
    .orderBy('kind')
    .orderBy('created_at')
    .execute();
  const [address] = sources.flatMap((source) => addressOf(source) ?? []);
  if (address === undefined) {
    throw refuse.state('without documentation', 'Add its public documentation first.', 'source.add');
  }
  return address;
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const names = (text: string, name: string): boolean =>
  new RegExp(`(?<![\\p{L}\\p{N}])${escaped(name)}(?![\\p{L}\\p{N}])`, 'iu').test(text);

/** All that has to hold before a trial starts, with its one instruction. */
async function mayTry(ctx: ReadContext, wanted: Wanted, lock: boolean) {
  let query = ctx.trx
    .selectFrom('products')
    .select(['name', 'key'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', wanted.product_id);
  // The second of two that come at once sees the trial of the first.
  if (lock) query = query.forUpdate();
  const product = await query.executeTakeFirst();
  if (product === undefined) throw refuse.notFound('product');
  const agent = await trialAgent(ctx.trx, wanted.agent);
  const { task } = wanted;
  let instruction: string;
  let check: string | null = null;
  if (wanted.kind === 'pick') {
    if (task === undefined) {
      throw refuse.invalid('task', 'Say something that the product solves, without naming the product.');
    }
    if (names(task, product.name)) {
      throw refuse.invalid('task', `It names ${product.name}, so it would not show what an agent picks.`);
    }
    if (wanted.source_id !== undefined) {
      throw refuse.invalid('source_id', 'A trial of the kind pick is given no documentation.');
    }
    if (wanted.check_command !== undefined) {
      throw refuse.invalid(
        'check_command',
        'A trial of the kind pick installs nothing that could be checked.',
      );
    }
    instruction = task;
  } else {
    if (task !== undefined) {
      throw refuse.invalid('task', 'A trial of the kind install has the same task every time.');
    }
    instruction = installInstruction(product.name, await documentationOf(ctx, wanted));
    check = wanted.check_command ?? (await checkCommandOf(ctx, wanted.product_id));
    if (check === null) {
      throw refuse.state(
        'without a check',
        'Give check_command, the one command that decides whether the product works, or keep it with its install path.',
        'source.install_save',
      );
    }
  }
  const running = await ctx.trx
    .selectFrom('agent_trials')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', wanted.product_id)
    .where('agent', '=', agent.key)
    .where('finished_at', 'is', null)
    .executeTakeFirst();
  if (running !== undefined) {
    throw refuse.state('running', `The trial ${running.id} tries ${agent.name} now.`, 'source.trial_get');
  }
  return { product, agent, instruction, check };
}

const dollars = (micros: number): string => `$${(micros / 1_000_000).toFixed(2)}`;

export default mainPart(contracts, {
  'source.trial_start': {
    acts_on: (_ctx, input) => ({
      product_id: input.product_id,
      record: { kind: 'product', id: input.product_id },
      cost_micros: trialMostMicros,
    }),
    async would(ctx, input) {
      const { product, agent } = await mayTry(ctx, input, false);
      const { cost_micros, from_trials } = await trialEstimate(ctx, { ...input, agent: agent.key });
      const about =
        from_trials === 0
          ? `It costs ${dollars(trialMostMicros)} at most.`
          : `It costs about ${dollars(cost_micros)}, by the last ${from_trials === 1 ? 'one' : from_trials}, and ${dollars(trialMostMicros)} at most.`;
      const does =
        input.kind === 'pick'
          ? `Gives ${agent.name} a task that ${product.name} solves, and sees what it picks.`
          : `Has ${agent.name} install ${product.name} from its public documentation, with no person.`;
      return { what: `${does} ${about}`, cost_micros };
    },
    async run(ctx, input) {
      const { agent, instruction, check } = await mayTry(ctx, input, true);
      await workOn(ctx, input.product_id);
      const trial = await ctx.trx
        .insertInto('agent_trials')
        .values({
          org_id: ctx.orgId,
          product_id: input.product_id,
          kind: input.kind,
          agent: agent.key,
          model: agent.model,
          image: agent.image,
          instruction,
          check_command: check,
          release_tag: input.release_tag ?? null,
          asked_by: ctx.who.membership_id,
          asked_via_login_id: ctx.who.login_id,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await ctx.enqueue({
        kind: 'trial.run',
        payload: { product_id: input.product_id, trial_id: trial.id },
        key: `trial.run:${trial.id}`,
      });
      ctx.record({ kind: 'agent_trial', id: trial.id, name: agent.name, product_id: input.product_id });
      ctx.audit({ details: { agent: agent.key, kind: input.kind, most_micros: trialMostMicros } });
      return shownOne(ctx, trial);
    },
  },

  'source.trial_list': {
    async run(ctx, input) {
      const { kind, agent, states, results } = input;
      const productId = input.product_id ?? ctx.productId ?? undefined;
      if (input.product_id !== undefined) await showProduct(ctx, input.product_id);
      const rows = await ctx.trx
        .selectFrom('agent_trials')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .$if(productId !== undefined, (query) => query.where('product_id', '=', productId ?? ''))
        .$if(kind !== undefined, (query) => query.where('kind', '=', kind ?? ''))
        .$if(agent !== undefined, (query) => query.where('agent', '=', agent ?? ''))
        .$if(states !== undefined, (query) => query.where(trialStateInSql, 'in', states ?? []))
        .$if(results !== undefined, (query) => query.where('result', 'in', results ?? []))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => row,
      );
      return { ...page, items: await showTrials(ctx, page.items) };
    },
  },

  'source.trial_get': {
    async run(ctx, input) {
      const trial = await ctx.trx
        .selectFrom('agent_trials')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', input.trial_id)
        .executeTakeFirst();
      if (trial === undefined) throw refuse.notFound('trial');
      ctx.inScope(trial.product_id);
      await showProduct(ctx, trial.product_id);
      return shownOne(ctx, trial);
    },
  },
});

async function shownOne(ctx: ReadContext, trial: Trial) {
  const [shown] = await showTrials(ctx, [trial]);
  if (shown === undefined) throw refuse.notFound('trial');
  return shown;
}
