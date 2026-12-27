/** What runs a coding agent in a clean container, for one trial. Chapter 10 section 5.6. */
import type { Clock } from '@superseo/api-contract/primitives';

interface Step {
  readonly tool: string;
  readonly did: string;
  readonly failed: boolean | null;
  readonly answer: string;
}
type Ending =
  | { readonly how: 'done'; readonly check: { readonly passed: boolean; readonly output: string } | null }
  | { readonly how: 'too_dear' | 'too_long' | 'interrupted' }
  | { readonly how: 'not_run'; readonly why: string };
interface Seen {
  readonly cost_micros: number;
  readonly model: string | null;
  readonly duration_ms: number;
  readonly steps: readonly Step[];
  readonly requests: readonly {
    readonly at: Date;
    readonly address: string;
    readonly was_allowed: boolean;
  }[];
  readonly output: string;
}
/** How a trial ends. What is left out: it cost and did nothing, in no time, and asked no model. */
export type FakeTrialEnd = Ending & Partial<Seen>;

interface Usage {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly reasoning: number;
}
interface Call {
  readonly at: Date;
  readonly model: string;
  readonly usage: Usage;
  readonly cost_micros: number;
  readonly ms: number;
  readonly is_whole: boolean;
}
/** A machine that is out of reach, after its agent had spent something or before. */
export class FakeTrialFault extends Error {
  readonly cost_micros: number;
  constructor(message: string, cost_micros = 0) {
    super(message);
    this.cost_micros = cost_micros;
  }
}
const used: Usage = { input: 1000, output: 200, cacheRead: 0, cacheWrite: 0, reasoning: 0 };

interface Work {
  readonly trial_id: string;
  readonly agent: { readonly key: string; readonly image: string };
  readonly model: string;
  readonly instruction: string;
  readonly check_command: string | null;
  readonly hosts: readonly string[];
  readonly most_micros: number;
  readonly spending: (micros: number, calls: readonly Call[]) => Promise<void>;
}

/** The same interface as `TrialMachine` of the worker. */
export function createFakeTrialMachine(clock: Clock) {
  const ran: Work[] = [];
  let ends: (FakeTrialEnd | Error)[] = [];
  return {
    /** The trials that it was given, the first one first. */
    ran: ran as readonly Work[],
    /** How the next trials end, in this order, and the last one from then on. An error: it is out of reach. */
    ends(...next: [FakeTrialEnd | Error, ...(FakeTrialEnd | Error)[]]): void {
      ends = next;
    },
    async run(work: Work, _signal: AbortSignal): Promise<Ending & Seen> {
      ran.push(work);
      const end = ends.length > 1 ? ends.shift() : ends[0];
      if (end === undefined) throw new Error('Nobody said how this trial ends');
      const cost_micros =
        end instanceof Error && !(end instanceof FakeTrialFault) ? 0 : (end.cost_micros ?? 0);
      const model = end instanceof Error ? 'sample-model' : (end.model ?? 'sample-model');
      if (cost_micros > 0) {
        await work.spending(1, []);
        const call = { at: clock.now(), model, usage: used, cost_micros, ms: 1000, is_whole: true };
        await work.spending(cost_micros, [call]);
      }
      if (end instanceof Error) throw end;
      return { cost_micros: 0, model: null, duration_ms: 0, steps: [], requests: [], output: '', ...end };
    },
  };
}
export type FakeTrialMachine = ReturnType<typeof createFakeTrialMachine>;
