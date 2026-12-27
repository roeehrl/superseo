/** The engines that are asked, and whether a round that opened now would read them. Chapter 10 section 4.1. */
import { type AnswerEngine, answerEngines } from '@superseo/api-contract/manifest/metrics';
import type { MainData, Wire } from '@superseo/api-contract/ops';
import type { ReadContext } from '../../context.ts';

export type EngineReady = Wire<MainData<'sample.schedule_get'>>['engines'][number];
export type Interface = 'consumer' | 'api';

const byKey = new Map<string, (typeof answerEngines)[number]>(answerEngines.map((one) => [one.key, one]));

export const engineName = (key: string): string => byKey.get(key)?.name ?? key;
/** The four assistants make the figure across engines. An AI Overview is a part of a results page. */
export const isAssistant = (key: string): boolean => byKey.get(key)?.in_pooled_figure ?? false;
export const isSignedIn = (key: string): boolean => byKey.get(key)?.sign_in === 'sampling_account';
/** The place of an engine in every list. */
export const enginePlace = (key: string): number => {
  const place = answerEngines.findIndex((one) => one.key === key);
  return place === -1 ? answerEngines.length : place;
};
/** The engines in the order of the design, each once. */
export const inOrder = (keys: readonly string[]): AnswerEngine[] =>
  answerEngines.map(({ key }) => key).filter((key) => keys.includes(key));

/** A first version asks every engine that the design reads, until a person says otherwise. */
export const firstEngines: readonly AnswerEngine[] = answerEngines.map(({ key }) => key);

export interface SamplingAccount {
  readonly id: string;
  readonly engine: string;
  readonly handle: string;
  readonly paused: boolean;
  readonly signed_in: boolean;
}

/** The accounts of the organization at the engines. The place of such an account has the key of its engine. */
export async function samplingAccounts(ctx: ReadContext): Promise<SamplingAccount[]> {
  const rows = await ctx.trx
    .selectFrom('accounts as account')
    .innerJoin('venues as venue', 'venue.id', 'account.venue_id')
    .select(['account.id', 'venue.network as engine', 'account.handle', 'account.paused_at'])
    .select((eb) =>
      eb
        .exists(
          eb
            .selectFrom('browser_profiles as profile')
            .select('profile.id')
            .where('profile.org_id', '=', ctx.orgId)
            .whereRef('profile.account_id', '=', 'account.id')
            .where('profile.state', '=', 'ready'),
        )
        .as('signed_in'),
    )
    .where('account.org_id', '=', ctx.orgId)
    .where('account.removed_at', 'is', null)
    .where(
      'venue.network',
      'in',
      answerEngines.map(({ key }) => key),
    )
    .orderBy('account.created_at')
    .orderBy('account.id')
    .execute();
  return rows.map(({ paused_at, signed_in, ...row }) => ({
    ...row,
    paused: paused_at !== null,
    signed_in: Boolean(signed_in),
  }));
}

/** Every engine of the design, with whether these lists have it on and what keeps it from being read. */
export function readinessOf(
  accounts: readonly SamplingAccount[],
  on: { readonly engines: readonly string[]; readonly api_engines: readonly string[] },
): EngineReady[] {
  return answerEngines.map(({ key, name, sign_in }) => {
    const byApi = on.api_engines.includes(key);
    const needsAccount = sign_in === 'sampling_account' && !byApi;
    const own = accounts.filter(({ engine }) => engine === key);
    const open = own.filter(({ paused }) => !paused);
    const healthy = open.find(({ signed_in }) => signed_in);
    const why_not =
      !needsAccount || healthy !== undefined
        ? null
        : own.length === 0
          ? ('no_account' as const)
          : open.length === 0
            ? ('account_paused' as const)
            : ('needs_sign_in' as const);
    return {
      engine: key,
      name,
      on: on.engines.includes(key),
      interface: byApi ? ('api' as const) : ('consumer' as const),
      needs_account: needsAccount,
      ready: why_not === null,
      why_not,
      account_id: needsAccount ? ((healthy ?? open[0] ?? own[0])?.id ?? null) : null,
    };
  });
}
