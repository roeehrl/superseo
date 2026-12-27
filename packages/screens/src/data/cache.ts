/**
 * What was read, and when it is read again. Chapter 05 section 2: an event of the stream makes a reading old, and
 * nothing asks at an interval. TanStack Query holds the answers and joins equal questions. It decides nothing by
 * itself: no retry, no reading again because a window came to the front.
 */
import { ApiFault } from '@superseo/api-client';
import { type AnyContract, isBuiltContract } from '@superseo/api-contract/ops/contract';
import { leaveOut, mapTagged } from '@superseo/api-contract/ops/walk';
import type { Answer, Clock, Refusal } from '@superseo/api-contract/primitives';
import { type InfiniteData, type Query, QueryClient, type QueryKey } from '@tanstack/react-query';
import { createStore, type Store } from '../define/store.ts';
import type { Server } from '../define/types.ts';
import type { LiveEvent } from '../live/reader.ts';
import type { KeptStore } from '../platform/types.ts';
import { concerns, type DependsOn, type RecordRef, shows } from './events.ts';

export interface CallOptions {
  readonly confirm?: boolean | undefined;
  readonly idempotencyKey?: string | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly background?: boolean | undefined;
}
/** The client of either server, once the types of the operation were checked at the hook. */
export type Call = (name: string, input: object, options?: CallOptions) => Promise<Answer<unknown>>;

/** An answer, with the moment that it was read at. */
export interface Reading {
  readonly answer: Answer<unknown>;
  readonly read_at: string;
  /** It comes from this phone, because the server was not reached. */
  readonly is_kept: boolean;
}

/** Whether the server answers. It is known from the last call, whatever the call was. */
export interface Reach {
  readonly is_reached: boolean;
  readonly at: string | null;
}

export interface CacheOptions {
  readonly server: Server;
  readonly call: Call;
  readonly clock: Clock;
  readonly kept: KeptStore | null;
  readonly contractOf: (operation: string) => Promise<AnyContract>;
  /** The organization that the answers belong to. */
  readonly owner: () => string | null;
  readonly newKey: () => string;
  /** The session is over, or a sensitive act needs a new sign-in. */
  readonly onExpired: (refusal: Refusal) => void;
}

export interface Cache {
  readonly queries: QueryClient;
  readonly reach: Store<Reach>;
  /** One call, that keeps `reach` and tells of a session that is over. Every call of the apps goes through it. */
  call: Call;
  newKey(): string;
  keyOf(operation: string, input: object, paged?: boolean): QueryKey;
  read(
    key: QueryKey,
    operation: string,
    input: object,
    more: { signal: AbortSignal; keep: boolean },
  ): Promise<Reading>;
  /** What makes a reading old. The last word of whoever shows it counts. */
  dependsOn(key: QueryKey, on: DependsOn): void;
  onEvent(event: LiveEvent): void;
  onProgress(record: RecordRef): void;
  /** Reads again what is on the page, and forgets the rest. */
  onMissed(): void;
  /** Makes the answers of these operations old: after an act. All of them without a name. */
  refresh(operations?: readonly string[]): void;
  /** Changes what is shown before the server answered. The function that comes back puts it as it was. */
  change(operation: string, make: (data: unknown) => unknown): () => void;
  /** An agent opened what is on the page now: it does not keep the person's session alive. */
  setOpenedByAgent(is: boolean): void;
  clear(): void;
  close(): void;
}

/** How long a burst is let to grow. A run that writes ten events makes a page read once. */
const joinFor = 250;

/** The same question in the same words, whatever the order of its fields. One that is left out is not there. */
export function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value !== 'object' || value === null) return value;
  const fields = Object.entries(value).filter(([, held]) => held !== undefined);
  return Object.fromEntries(
    fields.sort(([one], [other]) => (one < other ? -1 : 1)).map(([name, held]) => [name, canonical(held)]),
  );
}

export const isAboutSignIn = ({ reason, next }: Refusal): boolean =>
  reason === 'expired' && next?.screen === 'SignIn';

const operationOf = (query: Query): string => String(query.queryKey[2]);

export function createCache(options: CacheOptions): Cache {
  const { clock, kept } = options;
  const queries = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: Number.POSITIVE_INFINITY,
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        networkMode: 'always',
        structuralSharing: true,
      },
    },
  });
  const reach = createStore<Reach>({ is_reached: true, at: null });
  const depends = new Map<string, DependsOn>();
  /** Those that nobody asked for: the next reading of each says so. */
  const background = new Set<string>();
  const old = new Set<string>();
  const closed = new AbortController();
  let joining = false;
  let openedByAgent = false;

  const stopListening = queries.getQueryCache().subscribe((event) => {
    const { type, query } = event;
    // All the pages of a list are read in one go, and the mark holds until the last of them.
    if (type === 'updated' && (event.action.type === 'success' || event.action.type === 'error'))
      background.delete(query.queryHash);
    if (type !== 'removed') return;
    depends.delete(query.queryHash);
    background.delete(query.queryHash);
    old.delete(query.queryHash);
  });

  const all = () => queries.getQueryCache().getAll();

  /** What is on the page is read again now, and the rest when it is next shown. */
  function readAgain(chosen: readonly Query[]): void {
    // One that is not on the page waits until the person opens it, and is their own reading then.
    for (const query of chosen) if (query.isActive()) background.add(query.queryHash);
    const hashes = new Set(chosen.map(({ queryHash }) => queryHash));
    void queries.invalidateQueries({ predicate: ({ queryHash }) => hashes.has(queryHash) });
  }

  function makeOld(hashes: Iterable<string>): void {
    for (const hash of hashes) old.add(hash);
    if (joining || old.size === 0) return;
    joining = true;
    void clock.wait(joinFor, closed.signal).then(
      () => {
        joining = false;
        const chosen = all().filter(({ queryHash }) => old.has(queryHash));
        old.clear();
        readAgain(chosen);
      },
      () => {},
    );
  }

  const dependent = (test: (on: DependsOn) => boolean) =>
    [...depends].filter(([, on]) => test(on)).map(([hash]) => hash);

  const call: Call = async (name, input, more = {}) => {
    try {
      const answer = await options.call(name, input, more);
      reach.set({ is_reached: true, at: clock.now().toISOString() });
      // An approval or a pass can be past its time too, and that is for the page to say.
      if (answer.status === 'refused' && isAboutSignIn(answer.refusal)) options.onExpired(answer.refusal);
      return answer;
    } catch (error) {
      if (error instanceof ApiFault && error.status === null)
        reach.set({ is_reached: false, at: reach.get().at });
      throw error;
    }
  };

  const nameOf = (key: QueryKey) => JSON.stringify(key);

  /** Without what a person was to see one time, and not at all where the level hid something. */
  async function keep(key: QueryKey, operation: string, reading: Reading): Promise<void> {
    const { answer } = reading;
    if (kept === null || answer.status !== 'ok' || (answer.placeholder?.length ?? 0) > 0) return;
    const contract = await options.contractOf(operation);
    if (!isBuiltContract(contract)) return;
    const data = mapTagged(contract.output, answer.data, ({ kind }, value) =>
      kind === 'material' ? value : leaveOut,
    );
    await kept.write(nameOf(key), JSON.stringify({ ...reading, answer: { ...answer, data } }));
  }

  return {
    queries,
    reach,
    call,
    newKey: options.newKey,
    keyOf: (operation, input, paged = false) => [
      options.server,
      options.owner(),
      operation,
      canonical(input),
      ...(paged ? ['pages'] : []),
    ],

    async read(key, operation, input, { signal, keep: isKept }) {
      const hash = queries.getQueryCache().find({ queryKey: key, exact: true })?.queryHash ?? '';
      const asked = background.has(hash) || openedByAgent;
      let answer: Answer<unknown>;
      try {
        answer = await call(operation, input, { signal, ...(asked ? { background: true } : {}) });
      } catch (error) {
        const isAway = error instanceof ApiFault && error.status === null;
        // What the page shows already is newer than what the phone kept.
        const isShown = queries.getQueryData(key) !== undefined;
        const last = isAway && isKept && !isShown ? await kept?.read(nameOf(key)).catch(() => null) : null;
        if (last) return { ...(JSON.parse(last) as Reading), is_kept: true };
        throw error;
      }
      const reading: Reading = { answer, read_at: clock.now().toISOString(), is_kept: false };
      if (isKept) await keep(key, operation, reading).catch(() => {});
      return reading;
    },

    dependsOn(key, on) {
      const query = queries.getQueryCache().find({ queryKey: key, exact: true });
      if (query !== undefined) depends.set(query.queryHash, on);
    },
    onEvent: (event) => makeOld(dependent((on) => concerns(on, event))),
    onProgress: (record) => makeOld(dependent((on) => shows(on, record))),

    onMissed() {
      queries.removeQueries({ type: 'inactive' });
      readAgain(all());
    },
    refresh(operations) {
      readAgain(all().filter((query) => operations === undefined || operations.includes(operationOf(query))));
    },

    change(operation, make) {
      const before = queries.getQueriesData<Reading | InfiniteData<Reading>>({
        predicate: (query) => operationOf(query) === operation,
      });
      const changed = (reading: Reading): Reading =>
        reading.answer.status === 'ok'
          ? { ...reading, answer: { ...reading.answer, data: make(reading.answer.data) } }
          : reading;
      for (const [key, held] of before) {
        if (held === undefined) continue;
        queries.setQueryData(
          key,
          'pages' in held ? { ...held, pages: held.pages.map(changed) } : changed(held),
        );
      }
      return () => {
        for (const [key, held] of before) queries.setQueryData(key, held);
      };
    },

    setOpenedByAgent(is) {
      openedByAgent = is;
    },
    clear() {
      queries.clear();
      depends.clear();
      background.clear();
      old.clear();
      openedByAgent = false;
    },
    close() {
      closed.abort();
      stopListening();
      queries.clear();
    },
  };
}
