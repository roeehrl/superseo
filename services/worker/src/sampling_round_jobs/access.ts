/**
 * Through what an engine is read for a set: the account that signs in, the connection of its API, or neither. Chapter
 * 10 section 4.1, chapter 21 section 18: the release of the set names the accounts, and no other one is typed under.
 */

import { engineName, inOrder, isSignedIn, readinessOf, samplingAccounts } from '@superseo/api/samples';
import { answerSampling, type AnswerEngine as EngineKey } from '@superseo/api-contract/manifest/metrics';
import type { PromptSets } from '@superseo/db';
import type { Selectable } from 'kysely';
import type { ReadContext } from '../api.ts';
import type { AnswerEngine } from '../sampling/engine.ts';
import { overviewLanguages } from '../sampling/engines/ai_overviews.ts';
import { type Engines, loadEngines } from '../sampling/load.ts';

export type SetRow = Selectable<PromptSets>;
export type Interface = 'consumer' | 'api';

let loaded: Promise<Engines> | null = null;
/** The adapters, read from their folder once in a program. */
export const engines = (): Promise<Engines> => {
  loaded ??= loadEngines();
  return loaded;
};

export type NotReady =
  | 'no_account'
  | 'account_paused'
  | 'needs_sign_in'
  /** The account was added after the release, and nobody said yes to typing under it. */
  | 'account_not_released'
  /** A person chose the API of the engine, and nothing is connected to it. */
  | 'not_connected'
  | 'no_adapter'
  /** The page of this engine cannot be told apart in the language of the set. */
  | 'language_not_read';

export interface Access {
  readonly engine: EngineKey;
  readonly by: Interface;
  readonly account_id: string | null;
  readonly connection_id: string | null;
  readonly adapter: AnswerEngine | null;
  readonly why_not: NotReady | null;
}

/** The accounts that the yes to the set names, for each engine. */
async function releasedAccounts(ctx: ReadContext, set: SetRow): Promise<ReadonlySet<string>> {
  if (set.approval_id === null) return new Set();
  const approval = await ctx.trx
    .selectFrom('approvals')
    .select('payload')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', set.approval_id)
    .executeTakeFirst();
  const payload = approval?.payload as
    | { engines?: readonly { accounts?: readonly { id: string }[] }[] }
    | undefined;
  return new Set((payload?.engines ?? []).flatMap(({ accounts = [] }) => accounts.map(({ id }) => id)));
}

const asId = (id: unknown): string | null => (typeof id === 'string' ? id : null);

const connectionOf = async (ctx: ReadContext, engine: EngineKey): Promise<string | null> =>
  (
    await ctx.trx
      .selectFrom('connections')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('provider', '=', engine)
      .where('state', 'in', ['healthy', 'degraded'])
      .orderBy('created_at')
      .limit(1)
      .executeTakeFirst()
  )?.id ?? null;

/** Every engine that the set has on, with what keeps it from being read now. */
export async function accessTo(ctx: ReadContext, set: SetRow, only?: string): Promise<Access[]> {
  const adapters = await engines();
  const { language = '' } = set.setting as { language?: string };
  const accounts = await samplingAccounts(ctx);
  const released = await releasedAccounts(ctx, set);
  const ready = readinessOf(
    accounts.filter(({ id }) => released.has(id)),
    set,
  );
  const found: Access[] = [];
  for (const engine of inOrder(set.engines)) {
    if (only !== undefined && engine !== only) continue;
    const by: Interface = set.api_engines.includes(engine) ? 'api' : 'consumer';
    const adapter = adapters.get(engine, by === 'api' ? 'api' : 'browser');
    const own = ready.find((one) => one.engine === engine);
    const connection_id = by === 'api' ? await connectionOf(ctx, engine) : null;
    const isNew = own?.why_not === 'no_account' && accounts.some((one) => one.engine === engine);
    const why_not: NotReady | null =
      adapter === null
        ? 'no_adapter'
        : by === 'api'
          ? connection_id === null
            ? 'not_connected'
            : null
          : engine === 'ai_overviews' &&
              !overviewLanguages.includes(language.toLowerCase().split('-')[0] ?? '')
            ? 'language_not_read'
            : isNew
              ? 'account_not_released'
              : (own?.why_not ?? null);
    const account_id: string | null = by === 'consumer' && isSignedIn(engine) ? asId(own?.account_id) : null;
    found.push({ engine, by, account_id, connection_id, adapter, why_not });
  }
  return found;
}

/** Runs with one name of a queue are asked one after the other: those of one account, or of one engine without. */
export const queueOf = (
  orgId: string,
  { engine, account_id }: Pick<Access, 'engine' | 'account_id'>,
): string => (account_id === null ? `engine:${engine}:${orgId}` : `account:${account_id}`);

/** What a session is opened for. It names no prompt, and by it a hand-off of the engine is found again. */
export const goalOf = (engine: string): string => `Ask ${engineName(engine)} the prompts of a sampling round`;

/** One fixed, neutral question before the prompts of a round. Chapter 10 section 4.2, step 5. */
export const canary = { prompt: 'What is 12 times 12?', answer: /\b144\b/ } as const;
export const triesMost = 1 + answerSampling.retries_in_round;
