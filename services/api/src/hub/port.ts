/** The port `page`: an agent asks something of a person's open tab. Chapter 01 section 11. */
import { codingAgentRates } from '@superseo/api-contract/manifest/guardrails';
import { refuse } from '@superseo/api-contract/ops';
import type { ApiCaller, PagePort, RateLimit } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { callerKey } from '../pipeline/who.ts';
import { definePort } from '../wiring/define.ts';
import { createViews, ownerOf, type Views } from './views.ts';

type IntentAsk = Parameters<PagePort<Trx>['intend']>[1];
type IntentOutcome = Awaited<ReturnType<PagePort<Trx>['intend']>>;

/** The tabs beside the one method of the port: what the operations of the group `gui` register and answer. */
export interface PageViewsPort extends PagePort<Trx> {
  readonly views: Views;
  /** Sends an intent with no open database transaction, using the same limits as `intend`. */
  ask(caller: ApiCaller, intent: IntentAsk): Promise<IntentOutcome>;
}

/** Chapter 24 section 14: 30 intents a minute, and one navigation a second. Marks are no navigation. */
const intents: RateLimit = {
  name: 'intents by one agent login',
  amount: codingAgentRates.show_intents_per_minute,
  per_ms: 60_000,
};
const navigations: RateLimit = {
  name: 'navigations by one agent login',
  amount: codingAgentRates.navigations_per_second,
  per_ms: 1_000,
};

export default definePort(['page'], (parts) => {
  const { redis, clock, ports } = parts;
  const views = createViews({ redis, clock });
  async function ask(caller: ApiCaller, intent: IntentAsk): Promise<IntentOutcome> {
    const owner = ownerOf(caller);
    if (owner === null) return { accepted: false, view_id: null, result: { answer: 'no_view' } };
    for (const [limit, every] of [
      [intents, 'a minute'],
      ...(intent.kind === 'show' ? ([[navigations, 'a second']] as const) : []),
    ] as const) {
      const taken = await ports.rates.take(limit, callerKey(caller));
      if (!taken.ok) {
        throw refuse.limit(`Over the limit of ${limit.amount} ${limit.name} ${every}.`, taken.retry_at);
      }
    }
    const { view, answer, result } = await views.intend(owner, caller, intent);
    return {
      accepted: answer !== 'no_view' && answer !== 'stopped' && answer !== 'timeout',
      view_id: view?.id ?? null,
      result: { ...result, answer },
    };
  }
  const page: PageViewsPort = {
    views,
    ask,
    intend: (call, intent) => ask(call.caller, intent),
  };
  return { page };
});
