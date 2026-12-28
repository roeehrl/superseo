/**
 * What was read, and when it is read again. Chapter 05 section 2: an event of the stream makes a reading old, and
 * nothing asks at an interval. TanStack Query holds the answers and joins equal questions. It decides nothing by
 * itself: no retry, no reading again because a window came to the front.
 */
import { ApiFault } from '@superseo/api-client';
import { type AnyContract, isBuiltContract } from '@superseo/api-contract/ops/contract';
import { leaveOut, mapTagged } from '@superseo/api-contract/ops/walk';
import type { Answer, Clock, Refusal } from '@superseo/api-contract/primitives';
import { hashKey, type InfiniteData, type Query, QueryClient, type QueryKey } from '@tanstack/react-query';
import { createStore, type Store } from '../define/store.ts';
import type { Server } from '../define/types.ts';
import type { LiveEvent } from '../live/reader.ts';
import { readKept } from '../platform/keep.ts';
import type { KeptStore } from '../platform/types.ts';
import { isAboutOrganization, isAboutViewAs } from '../session/session.ts';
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

/**
 * The server refused to read again what is on the page, or to read on, for now: too many calls, or a pause. What is
 * shown stays, as it does when nothing came back, and `refusal` says why.
 */
export class NotNow extends ApiFault {
  readonly refusal: Refusal;

  constructor(operation: string, refusal: Refusal) {
    super(operation, null, null);
    this.name = 'NotNow';
    this.refusal = refusal;
  }
}

const isForNow = ({ reason }: Refusal): boolean => reason === 'limit' || reason === 'switch';

/** What one part of a page said of a question. */
export interface Dependence {
  /** The part is gone. What it said holds while the answer is in the cache, for whoever opens it next. */
  rest(): void;
  /** The part says something else now. */
  drop(): void;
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
  /** Whose the answers are: the person, the organization, and "View as". */
  readonly owner: () => string | null;
  readonly newKey: () => string;
  /** The session is over or elsewhere, or a sensitive act needs a new sign-in. */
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
    /** `isMore`: a later page of a list, whose refusal takes nothing away. */
    more: { signal: AbortSignal; keep: boolean; isMore?: boolean },
  ): Promise<Reading>;
  /** What makes a reading old. Several parts may show one answer, and each says it for itself. */
  dependsOn(key: QueryKey, on: DependsOn): Dependence;
  /**
   * Until the function that comes back is called, work on one of these records makes every reading of these operations
   * old: for a job whose end is no event.
   */
  follow(records: readonly RecordRef[], operations: readonly string[]): () => void;
  onEvent(event: LiveEvent): void;
  onProgress(record: RecordRef): void;
  /** Reads again what is on the page, and forgets the rest. */
  onMissed(): void;
  /**
   * The stream began. Without a number to go on from it tells nothing of what was before, so all that was asked
   * for until now is asked for again.
   */
  onStarted(isResumed: boolean): void;
  /**
   * A stream is being opened. A reading waits for it, a second at most: one that was asked for before the stream began
   * may miss what happened between the two, and has to be asked for twice.
   */
  onFollowing(): void;
  /** The stream did not open. What waits for it is asked for now. */
  onAway(): void;
  /** No stream tells of anything until the next one starts. */
  onStopped(): void;
  /** The session is known again: what the page still shows and `clear` emptied is read. */
  resume(): void;
  /** Reads again what came from this phone and not from the server. */
  refreshKept(): void;
  /** Makes the answers of these operations old: after an act. All of them without a name. */
  refresh(operations?: readonly string[]): void;
  /** Changes what is shown before the server answered. The function that comes back puts it as it was. */
  change(operation: string, make: (data: unknown) => unknown): () => void;
  /** An agent opened what is on the page now: it does not keep the person's session alive. */
  setOpenedByAgent(is: boolean): void;
  /** Ends when nothing of before is being written to the phone any more. */
  clear(): Promise<void>;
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

/** How long a reading waits for the stream that is to tell of what changes it. */
const longestGate = 1000;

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
  /** What each part said, by question. `isHere` is false once the part is gone. */
  const depends = new Map<string, Set<{ readonly on: DependsOn; readonly text: string; isHere: boolean }>>();
  /** Those that nobody asked for: the next reading of each says so. */
  const background = new Set<string>();
  const old = new Set<string>();
  /** They became old while they were being read. The answer that is on its way is from before. */
  const late = new Set<string>();
  /** Those that were asked for before the stream began. */
  const unfollowed = new Set<string>();
  let isFollowed = false;
  /** Held while a stream is being opened for the first time. */
  let gate: { readonly opened: Promise<void>; readonly open: () => void } | null = null;
  const closed = new AbortController();
  let joining = false;
  let openedByAgent = false;
  /** One more with each `clear`: what was asked for under another one is not kept. */
  let epoch = 0;
  const writes = new Set<Promise<void>>();

  const stopListening = queries.getQueryCache().subscribe((event) => {
    const { type, query } = event;
    const { queryHash: hash } = query;
    // All the pages of a list are read in one go, and the mark holds until the last of them.
    if (type === 'updated' && (event.action.type === 'success' || event.action.type === 'error')) {
      background.delete(hash);
      if (query.state.fetchStatus === 'idle' && late.delete(hash)) queueMicrotask(() => readAgain([query]));
    }
    if (type !== 'removed') return;
    depends.delete(hash);
    background.delete(hash);
    old.delete(hash);
    late.delete(hash);
    unfollowed.delete(hash);
  });

  const all = () => queries.getQueryCache().getAll();

  /**
   * Whether a reading is on its way that a new one would join or stop: the first of a question, and the next page
   * of a list. Any other is simply asked again.
   */
  const isBetween = ({ state }: Query): boolean =>
    state.fetchStatus !== 'idle' &&
    (state.data === undefined || (state.fetchMeta?.fetchMore ?? null) !== null);

  /** What is on the page is read again now, and the rest when it is next shown. */
  function readAgain(chosen: readonly Query[]): void {
    const hashes = new Set<string>();
    for (const query of chosen) {
      if (isBetween(query)) late.add(query.queryHash);
      else hashes.add(query.queryHash);
      // One that is not on the page waits until the person opens it, and is their own reading then.
      if (!isBetween(query) && query.isActive()) background.add(query.queryHash);
    }
    if (hashes.size > 0)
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

  const followed = new Set<{ readonly on: DependsOn; readonly operations: readonly string[] }>();
  /** What reads one of the operations that a page follows by the work on this record. */
  const following = (record: RecordRef) => {
    const operations = [...followed].filter(({ on }) => shows(on, record)).flatMap((one) => one.operations);
    return all()
      .filter((query) => operations.includes(operationOf(query)))
      .map(({ queryHash }) => queryHash);
  };

  const dependent = (test: (on: DependsOn) => boolean) =>
    [...depends].filter(([, said]) => [...said].some(({ on }) => test(on))).map(([hash]) => hash);

  const call: Call = async (name, input, more = {}) => {
    try {
      const answer = await options.call(name, input, more);
      reach.set({ is_reached: true, at: clock.now().toISOString() });
      // An approval or a pass can be past its time too, and that is for the page to say.
      if (
        answer.status === 'refused' &&
        [isAboutSignIn, isAboutViewAs, isAboutOrganization].some((isAbout) => isAbout(answer.refusal))
      )
        options.onExpired(answer.refusal);
      return answer;
    } catch (error) {
      if (error instanceof ApiFault && error.status === null)
        reach.set({ is_reached: false, at: reach.get().at });
      throw error;
    }
  };

  const nameOf = (key: QueryKey) => JSON.stringify(key);

  /** What a phone may hold of an answer, or null: nothing where the level hid something, or it was refused. */
  async function keepable(operation: string, answer: Answer<unknown>): Promise<object | null> {
    if (answer.status !== 'ok' || (answer.placeholder?.length ?? 0) > 0) return null;
    const contract = await options.contractOf(operation);
    if (!isBuiltContract(contract)) return null;
    // Without what a person was to see one time.
    const data = mapTagged(contract.output, answer.data, ({ kind }, value) =>
      kind === 'material' ? value : leaveOut,
    );
    return { ...answer, data };
  }

  async function keep(key: QueryKey, operation: string, reading: Reading, since: number): Promise<void> {
    if (kept === null) return;
    const { answer } = reading;
    if (answer.status === 'refused' && isForNow(answer.refusal)) return;
    const found = await keepable(operation, answer).catch(() => null);
    // Whoever it was read for has left, or is elsewhere, and what they had is already gone.
    if (since !== epoch) return;
    // What was kept before is no longer theirs to see, when this may not be kept.
    const work =
      found === null
        ? kept.remove(nameOf(key))
        : kept.write(nameOf(key), JSON.stringify({ ...reading, answer: found }));
    const done = work.catch(() => {});
    writes.add(done);
    await done;
    writes.delete(done);
  }

  const readingsOf = (query: Query): readonly Reading[] => {
    const data = query.state.data as Reading | InfiniteData<Reading> | undefined;
    if (data === undefined) return [];
    return 'pages' in data ? data.pages : [data];
  };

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

    async read(key, operation, input, { signal, keep: isKept, isMore = false }) {
      const hash = hashKey(key);
      const since = epoch;
      const asked = background.has(hash) || openedByAgent;
      if (gate !== null) await gate.opened;
      signal.throwIfAborted();
      if (!isFollowed) unfollowed.add(hash);
      const shown = () => {
        const query = queries.getQueryCache().get(hash);
        return query === undefined ? [] : readingsOf(query);
      };
      let answer: Answer<unknown>;
      try {
        answer = await call(operation, input, { signal, ...(asked ? { background: true } : {}) });
      } catch (error) {
        const isAway = error instanceof ApiFault && error.status === null;
        // What the page shows already is newer than what the phone kept.
        if (!isAway || !isKept || shown().length > 0) throw error;
        const last = (await readKept(kept, nameOf(key))) as Reading | null;
        if (last === null || since !== epoch) throw error;
        return { ...last, is_kept: true };
      }
      if (answer.status === 'refused') {
        const { refusal } = answer;
        const isShown = shown()[0]?.answer.status === 'ok';
        if (isMore || (isShown && isForNow(refusal))) throw new NotNow(operation, refusal);
      }
      const reading: Reading = { answer, read_at: clock.now().toISOString(), is_kept: false };
      if (isKept) await keep(key, operation, reading, since);
      return reading;
    },

    dependsOn(key, on) {
      const hash = hashKey(key);
      const said = depends.get(hash) ?? new Set();
      depends.set(hash, said);
      const text = JSON.stringify(canonical(on));
      // The same words of a part that is gone are said again by this one.
      for (const one of said) if (!one.isHere && one.text === text) said.delete(one);
      const mine = { on, text, isHere: true };
      said.add(mine);
      return {
        rest: () => {
          mine.isHere = false;
        },
        drop: () => void said.delete(mine),
      };
    },
    follow(records, operations) {
      const mine = { on: { events: [], records }, operations };
      followed.add(mine);
      return () => void followed.delete(mine);
    },
    onEvent: (event) => makeOld(dependent((on) => concerns(on, event))),
    onProgress: (record) => makeOld([...dependent((on) => shows(on, record)), ...following(record)]),

    onMissed() {
      queries.removeQueries({ type: 'inactive' });
      readAgain(all());
    },
    onStarted(isResumed) {
      isFollowed = true;
      gate?.open();
      const before = new Set(unfollowed);
      unfollowed.clear();
      if (!isResumed) readAgain(all().filter(({ queryHash }) => before.has(queryHash)));
    },
    onFollowing() {
      isFollowed = false;
      gate?.open();
      const timer = new AbortController();
      const opened = clock.wait(longestGate, timer.signal).catch(() => {});
      gate = { opened, open: () => timer.abort() };
      const mine = gate;
      void opened.then(() => {
        if (gate === mine) gate = null;
      });
    },
    onAway: () => gate?.open(),
    onStopped() {
      isFollowed = false;
      gate?.open();
    },
    resume() {
      const mine = options.owner();
      for (const query of all())
        if (
          query.queryKey[1] === mine &&
          query.isActive() &&
          query.state.fetchStatus === 'idle' &&
          query.state.status === 'pending'
        )
          void query.fetch().catch(() => {});
    },
    refreshKept() {
      const mine = options.owner();
      readAgain(
        all().filter(
          (query) =>
            query.queryKey[1] === mine &&
            query.state.fetchStatus === 'idle' &&
            readingsOf(query).some(({ is_kept }) => is_kept),
        ),
      );
    },
    refresh(operations) {
      readAgain(all().filter((query) => operations === undefined || operations.includes(operationOf(query))));
    },

    change(operation, make) {
      const changed = (reading: Reading): Reading =>
        reading.answer.status === 'ok'
          ? { ...reading, answer: { ...reading.answer, data: make(reading.answer.data) } }
          : reading;
      const undos: (() => void)[] = [];
      for (const query of all()) {
        const before = query.state.data as Reading | InfiniteData<Reading> | undefined;
        if (operationOf(query) !== operation || before === undefined) continue;
        const { queryKey: key } = query;
        /** To write into the cache makes an answer count as new, and this one is no newer than it was. */
        const write = (data: unknown) => {
          const { isInvalidated } = query.state;
          queries.setQueryData(key, data);
          if (isInvalidated) query.invalidate();
        };
        write('pages' in before ? { ...before, pages: before.pages.map(changed) } : changed(before));
        const written = query.state.data;
        undos.push(() => {
          // Something newer may stand there by now, and stays.
          if (query.state.data === written) write(before);
          if (queries.getQueryCache().get(query.queryHash) === query) readAgain([query]);
        });
      }
      return () => {
        for (const undo of undos) undo();
      };
    },

    setOpenedByAgent(is) {
      openedByAgent = is;
    },
    async clear() {
      epoch += 1;
      // What the page or its frame still shows is emptied, and keeps its place and what makes it old.
      for (const query of all())
        if (query.getObserversCount() > 0) query.reset();
        else queries.getQueryCache().remove(query);
      background.clear();
      old.clear();
      late.clear();
      unfollowed.clear();
      openedByAgent = false;
      await Promise.all(writes);
    },
    close() {
      closed.abort();
      stopListening();
      queries.clear();
    },
  };
}
