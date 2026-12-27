/**
 * Holding a call until a run, a job, an approval or a hand-off has settled, at most 50 seconds. Chapter 01
 * section 8. Nothing is lost when the call ends: the work goes on, and the next call follows it again.
 */
import { approvalRequestMachine } from '@superseo/api-contract/manifest/machines/approval_request';
import { handoffMachine } from '@superseo/api-contract/manifest/machines/browser_session';
import { runMachine } from '@superseo/api-contract/manifest/machines/run';
import { RefusedError, type ShownScreen } from '@superseo/api-contract/ops';
import type { Answer } from '@superseo/api-contract/primitives';
import { dataOf, whole } from './compose.ts';
import { listAt, textAt } from './read.ts';
import type { ToolRun } from './tool.ts';

export const longestHoldSeconds = 50;

/**
 * Without a line about the record its state is read again after this long. The hub looks at every event of
 * the organization, and a read for each would use up the login's calls.
 */
const recheckMs = 5_000;

const endStates = (machine: {
  readonly states: readonly { readonly key: string; readonly end?: true }[];
}): ReadonlySet<string> =>
  new Set(machine.states.filter((state) => state.end === true).map((state) => state.key));

const runEnds = endStates(runMachine);
const approvalEnds = endStates(approvalRequestMachine);
const handoffEnds = endStates(handoffMachine);

/** `settled`: a decision was taken, or it is over. `end`: nothing changes it any more. */
export const untilWords = ['settled', 'end'] as const;
export type Until = (typeof untilWords)[number];

export interface Followed {
  /** The kinds of record whose events are about it. None: only its operation tells how it stands. */
  readonly records: readonly string[];
  /** `orgId`: the organization of the record, which the admin server is told by name. */
  read(run: ToolRun, id: string, orgId?: string): Promise<Answer<unknown>>;
  state(data: unknown): string | undefined;
  /** `data` is what its operation answered: the state alone does not always say it. */
  settled(state: string, until: Until, data: unknown): boolean;
  /** Where it can be watched, when the operation's own answer names no screen. */
  while?(id: string): ShownScreen;
}

/**
 * An item that left by itself was never decided on by a person, so its approval is made `approved`. It has
 * settled when it left or was stopped. Chapter 21 section 8, and 28 section 2.
 */
const leavesByItself = (data: unknown): boolean => textAt(data, 'kind', 'approval.kind') === 'standing';

/** What a person can still do about an approved item that has not left. Undefined: nothing leaves. */
export function leavingText(kind: string, held: Pick<Held, 'state' | 'answer'>): string | undefined {
  if (kind !== 'approval' || held.state !== 'approved') return undefined;
  const at = textAt(dataOf(held.answer), 'leaves_at', 'approval.leaves_at');
  return at === undefined
    ? 'It has not left yet. approval.cancel stops it.'
    : `It leaves at ${at}. approval.cancel stops it.`;
}

const stateAt =
  (...kinds: readonly string[]) =>
  (data: unknown) =>
    textAt(data, 'state', ...kinds.map((kind) => `${kind}.state`));

/** A session has one hand-off at a time. None that is open: it is over. */
function handoffState(data: unknown): string | undefined {
  const states = [
    textAt(data, 'handoff.state', 'session.handoff.state'),
    ...(listAt(data, 'handoffs', 'session.handoffs') ?? []).map((handoff) => textAt(handoff, 'state')),
  ].filter((state) => state !== undefined);
  return states.find((state) => !handoffEnds.has(state)) ?? states.at(-1) ?? 'none';
}

export const mainFollowed = {
  run: {
    records: ['run'],
    read: (run, id) => run.main('run.get', { run_id: id }, whole),
    state: stateAt('run'),
    settled: (state) => runEnds.has(state),
    while: (id) => ({ screen: 'RunDetail', params: { run: id } }),
  },
  approval: {
    records: ['approval'],
    read: (run, id) => run.main('approval.get', { approval_id: id }, whole),
    state: stateAt('approval'),
    settled: (state, until, data) =>
      until === 'end' || leavesByItself(data) ? approvalEnds.has(state) : state !== 'pending',
    while: (id) => ({ screen: 'ApprovalDetail', params: { approval: id } }),
  },
  standing: {
    records: ['standing_approval'],
    read: (run, id) => run.main('standing.get', { standing_approval_id: id }, whole),
    state: stateAt('standing_approval', 'standing'),
    settled: (state, until) =>
      until === 'end' ? ['ended', 'declined'].includes(state) : state !== 'proposed',
  },
  handoff: {
    records: ['browser_session'],
    read: (run, id) => run.main('browser.session_get', { session_id: id }, whole),
    state: handoffState,
    settled: (state) => state === 'none' || handoffEnds.has(state),
  },
  job: {
    records: ['file'],
    read: (run, id) => run.main('file.get', { file_id: id }, whole),
    state: stateAt('file'),
    settled: (state) => state !== 'preparing',
  },
} satisfies Record<string, Followed>;

/** Every other word says that the job is over, one way or the other. */
const jobGoesOn: ReadonlySet<string> = new Set([
  'queued',
  'scheduled',
  'waiting',
  'pending',
  'running',
  'retrying',
]);

export const adminFollowed = {
  approval: {
    records: ['approval'],
    read: (run, id) => run.admin('approval.get', { approval_id: id }, whole),
    state: stateAt('approval', 'request'),
    settled: (state, until) =>
      until === 'end' ? !['pending', 'approved'].includes(state) : state !== 'pending',
  },
  job: {
    records: [],
    read: (run, id, org_id) =>
      run.admin('job.get', { job_id: id, ...(org_id === undefined ? {} : { org_id }) }, whole),
    state: stateAt('job'),
    settled: (state) => !jobGoesOn.has(state),
  },
} satisfies Record<string, Followed>;

export interface HoldAsk {
  readonly kind: string;
  readonly followed: Followed;
  readonly id: string;
  /** Of a job on the admin server. */
  readonly orgId?: string | undefined;
  readonly until: Until;
  readonly seconds: number;
  /** The number of an event, such as the one the starting call answered with. */
  readonly cursor?: number | undefined;
}

export interface Held {
  readonly settled: boolean;
  readonly state: string | null;
  readonly cursor: number;
  /** The last lines of what happened, the oldest first. */
  readonly progress: readonly string[];
  /** The last answer of its operation. */
  readonly answer: Answer<unknown>;
}

/** Holds until it has settled or the time is over. A refusal, of a read or of the hold, is thrown. */
export async function hold(run: ToolRun, ask: HoldAsk): Promise<Held> {
  const { host, signal } = run;
  const { followed, id, until } = ask;
  let last: { at: number; answer: Answer<unknown>; state: string | null } | undefined;
  let heard = false;
  const { done, value, lines, cursor } = await host.hub.follow({
    records: followed.records.map((kind) => ({ kind, id })),
    after: ask.cursor,
    forMs: ask.seconds * 1000,
    signal,
    onLine(line) {
      heard = true;
      // A client that went away hears nothing, and the hold ends by its signal.
      run.progress(line).catch(() => undefined);
    },
    async read() {
      const now = host.clock.now().getTime();
      if (last === undefined || heard || now - last.at >= recheckMs) {
        heard = false;
        const answer = await followed.read(run, id, ask.orgId);
        if (answer.status === 'refused') throw new RefusedError(answer.refusal);
        last = { at: now, answer, state: followed.state(dataOf(answer)) ?? null };
      }
      const { state } = last;
      return { done: state !== null && followed.settled(state, until, dataOf(last.answer)), value: last };
    },
  });
  signal.throwIfAborted();
  return { settled: done, state: value.state, cursor, progress: lines, answer: value.answer };
}
