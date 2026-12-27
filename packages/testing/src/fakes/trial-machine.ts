/** What runs a coding agent in a clean container, for one trial. Chapter 10 section 5.6. */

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
  readonly duration_ms: number;
  readonly steps: readonly Step[];
  readonly requests: readonly {
    readonly at: Date;
    readonly address: string;
    readonly was_allowed: boolean;
  }[];
  readonly output: string;
}
/** How a trial ends. What is left out: it cost and did nothing, in no time. */
export type FakeTrialEnd = Ending & Partial<Seen>;

interface Work {
  readonly trial_id: string;
  readonly agent: { readonly key: string; readonly image: string };
  readonly model: string;
  readonly instruction: string;
  readonly check_command: string | null;
  readonly hosts: readonly string[];
  readonly most_micros: number;
}

/** The same interface as `TrialMachine` of the worker. */
export function createFakeTrialMachine() {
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
      if (end instanceof Error) throw end;
      return { cost_micros: 0, duration_ms: 0, steps: [], requests: [], output: '', ...end };
    },
  };
}
export type FakeTrialMachine = ReturnType<typeof createFakeTrialMachine>;
