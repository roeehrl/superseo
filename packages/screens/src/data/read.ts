import { ApiFault } from '@superseo/api-client';
import type { Answer, Refusal } from '@superseo/api-contract/primitives';
import { type InfiniteData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type Engine, useEngine } from '../define/engine.ts';
import { usePageContext } from '../define/page-context.ts';
import type { Dependence, Reading } from './cache.ts';
import { canonical } from './cache.ts';
import type { DependsOn } from './events.ts';

type Ok = Extract<Answer<unknown>, { status: 'ok' }>;
export type Placeholders = readonly NonNullable<Ok['placeholder']>[number][];
export type OutsideTexts = readonly NonNullable<Ok['outside']>[number][];
export type Part = NonNullable<Ok['part']>;

interface About {
  /** When the server gave it. Null while nothing is there. */
  readonly readAt: string | null;
  /** The blocks that the observability level hides (chapter 05 section 4). */
  readonly placeholder: Placeholders;
  /** Text from outside. It is data, and is drawn by `Untrusted` alone. */
  readonly outside: OutsideTexts;
  /** Set when the answer was cut. */
  readonly part: Part | null;
  /** This phone had it, because nothing came back. It may be hours old. */
  readonly isKept: boolean;
  /** The last reading failed, and what is shown is older: "Could not refresh". A `NotNow` was refused, and says why. */
  readonly notRefreshed: ApiFault | null;
  readonly retry: () => void;
}

/** `idle`: there is nothing to ask yet, because the input is null. */
export type Read<Data> = About &
  (
    | { readonly state: 'ready'; readonly data: Data; readonly refusal: null; readonly fault: null }
    | { readonly state: 'refused'; readonly data: null; readonly refusal: Refusal; readonly fault: null }
    | { readonly state: 'failed'; readonly data: null; readonly refusal: null; readonly fault: ApiFault }
    | {
        readonly state: 'loading' | 'idle';
        readonly data: null;
        readonly refusal: null;
        readonly fault: null;
      }
  );

const nothing = { placeholder: [], outside: [], part: null, isKept: false, notRefreshed: null } as const;

/** What went wrong with no answer. A fault of our own code is not hidden behind "could not reach". */
const faultOf = (error: Error | null): ApiFault | null => {
  if (error === null || error instanceof ApiFault) return error;
  throw error;
};

function readOf(
  reading: Reading | undefined,
  error: Error | null,
  isIdle: boolean,
  retry: () => void,
): Read<unknown> {
  const fault = faultOf(error);
  if (reading === undefined) {
    const common = { ...nothing, readAt: null, retry, data: null, refusal: null } as const;
    if (fault !== null) return { ...common, state: 'failed', fault };
    return { ...common, state: isIdle ? 'idle' : 'loading', fault: null };
  }
  const { answer, read_at: readAt, is_kept: isKept } = reading;
  const common = {
    readAt,
    retry,
    placeholder: answer.placeholder ?? [],
    outside: answer.outside ?? [],
    part: answer.part ?? null,
    isKept,
    notRefreshed: fault,
    fault: null,
  } as const;
  if (answer.status === 'refused')
    return { ...common, state: 'refused', data: null, refusal: answer.refusal };
  if (answer.status !== 'ok') throw new Error(`A reading was answered ${answer.status}`);
  return { ...common, state: 'ready', data: answer.data, refusal: null };
}

/** The same object while its words are the same, so that an effect does not run at each drawing. */
function useSteady<Value>(value: Value): Value {
  const text = JSON.stringify(canonical(value));
  // biome-ignore lint/correctness/useExhaustiveDependencies: the text says all that the value does
  return useMemo(() => value, [text]);
}

/** What makes it old is told once the cache holds the question, and again when the page changes its mind. */
function useDepends(engine: Engine, key: readonly unknown[], on: DependsOn): void {
  const steady = useSteady(on);
  const steadyKey = useSteady(key);
  const said = useRef<{ readonly key: readonly unknown[]; readonly on: Dependence } | null>(null);
  useEffect(() => {
    // Of the same question it says this instead. What it said of another one stays with that one.
    if (said.current?.key === steadyKey) said.current.on.drop();
    const on = engine.cache.dependsOn(steadyKey, steady);
    said.current = { key: steadyKey, on };
    return () => on.rest();
  }, [engine, steadyKey, steady]);
}

export function useReadOperation(operation: string, input: object | null, on: DependsOn): Read<unknown> {
  const engine = useEngine();
  const { keep } = usePageContext();
  const { cache } = engine;
  const queryKey = cache.keyOf(operation, input ?? {});
  const query = useQuery<Reading>(
    {
      queryKey,
      enabled: input !== null,
      queryFn: ({ signal }) => cache.read(queryKey, operation, input ?? {}, { signal, keep }),
    },
    cache.queries,
  );
  useDepends(engine, queryKey, on);
  return readOf(query.data, query.error, input === null, () => void query.refetch());
}

/** What a list operation answers beside its rows. */
type Beside<Data> = Omit<Data, 'items' | 'next_cursor'>;
type ItemOf<Data> = Data extends { readonly items: readonly (infer Item)[] } ? Item : never;

export interface PagesOptions extends DependsOn {
  /**
   * While true, a list that is read does not jump: new rows wait behind "3 new" (18a section 6). A page gives
   * true while the list is scrolled, has the focus, or has a record open beside it.
   */
  readonly hold?: boolean | undefined;
  /** The id of a row. Without it, `id`. */
  readonly idOf?: ((item: never) => string) | undefined;
}

export type ReadPages<Data> = Omit<Read<Data>, 'data'> & {
  readonly items: readonly ItemOf<Data>[];
  /** What the first page answers beside its rows, such as counts. */
  readonly beside: Beside<Data> | null;
  /** New rows that wait to be shown. */
  readonly waiting: number;
  readonly showWaiting: () => void;
  readonly hasMore: boolean;
  readonly isReadingMore: boolean;
  /** The next page did not come, or was refused. What is above it stays, and `more` asks again. */
  readonly moreFault: ApiFault | null;
  readonly more: () => void;
};

type Row = Readonly<Record<string, unknown>>;
interface ListData {
  readonly items: readonly Row[];
  readonly next_cursor: string | null;
}

const listOf = (reading: Reading): ListData | null =>
  reading.answer.status === 'ok' ? (reading.answer.data as ListData) : null;

const idOfRow = (row: Row): string => {
  if (typeof row.id === 'string') return row.id;
  throw new Error('A row of this list has no `id`. Give `idOf`');
};

interface Shown {
  readonly question: string;
  readonly ids: readonly string[];
  readonly pages: number;
}

/**
 * The rows as the person last saw them. A row that changed changes in its place, and one that is gone goes. A new
 * one waits while the list is held, unless the person asked for more and it came with that. New rows push the last
 * ones over the end of what is read. While there is more to read, one that is missing from the end is taken to be
 * there, and is drawn as it was last seen.
 */
function useSteadyRows(
  pages: readonly (readonly Row[])[],
  question: string,
  hold: boolean,
  hasMore: boolean,
  idOf: (row: Row) => string,
) {
  const [shown, setShown] = useState<Shown>({
    question,
    ids: [],
    pages: 0,
  });
  const rows = new Map<string, Row>(pages.flat().map((row) => [idOf(row), row]));
  const isOther = shown.question !== question || shown.pages === 0;
  const loose = !hold || isOther;
  const asked = new Set(pages.slice(shown.pages).flat().map(idOf));
  const known = new Set(shown.ids);
  const all = [...rows.keys()];
  const seen = useRef<ReadonlyMap<string, Row>>(new Map());
  const last = shown.ids.findLastIndex((id) => rows.has(id));
  const isThere = (id: string, at: number) => rows.has(id) || (hasMore && rows.size > 0 && at > last);
  const ids = loose
    ? all
    : [...shown.ids.filter(isThere), ...all.filter((id) => !known.has(id) && asked.has(id))];
  const text = ids.join('\n');
  useEffect(() => {
    if (pages.length === 0) return;
    setShown((before) =>
      before.question === question && before.pages === pages.length && before.ids.join('\n') === text
        ? before
        : { question, ids: text === '' ? [] : text.split('\n'), pages: pages.length },
    );
  }, [question, text, pages.length]);
  const drawn = ids
    .map((id) => rows.get(id) ?? seen.current.get(id))
    .filter((row): row is Row => row !== undefined);
  useEffect(() => {
    seen.current = new Map<string, Row>(drawn.map((row) => [idOf(row), row]));
  });
  return {
    rows: drawn,
    waiting: all.length - ids.filter((id) => rows.has(id)).length,
    showWaiting: () => setShown({ question, ids: all, pages: pages.length }),
  };
}

export function useReadPagesOperation(
  operation: string,
  input: object | null,
  options: PagesOptions,
): ReadPages<unknown> {
  const engine = useEngine();
  const { keep } = usePageContext();
  const { cache } = engine;
  const { hold = false, idOf = idOfRow, ...on } = options;
  const queryKey = cache.keyOf(operation, input ?? {}, true);
  const query = useInfiniteQuery<Reading, Error, InfiniteData<Reading>, typeof queryKey, string | null>(
    {
      queryKey,
      enabled: input !== null,
      initialPageParam: null,
      queryFn: ({ signal, pageParam }) =>
        cache.read(
          queryKey,
          operation,
          { ...input, ...(pageParam === null ? {} : { cursor: pageParam }) },
          // The phone keeps the first page: the rest is asked for by hand.
          { signal, keep: keep && pageParam === null, isMore: pageParam !== null },
        ),
      getNextPageParam: (last) => listOf(last)?.next_cursor ?? null,
    },
    cache.queries,
  );
  useDepends(engine, queryKey, on);

  const readings = query.data?.pages ?? [];
  const [first] = readings;
  // A later page that was refused does not take away the rows above it. The person sees why where they asked.
  const moreFault = query.isFetchNextPageError ? faultOf(query.error) : null;
  const { data: _, ...read } = readOf(
    first,
    query.isFetchNextPageError ? null : query.error,
    input === null,
    () => void query.refetch(),
  );
  const lists = readings.flatMap((reading) => listOf(reading) ?? []);
  const outside = readings.flatMap((reading) => reading.answer.outside ?? []);
  const question = JSON.stringify(queryKey);
  const { rows, waiting, showWaiting } = useSteadyRows(
    lists.map(({ items }) => items),
    question,
    hold,
    query.hasNextPage,
    idOf as (row: Row) => string,
  );
  const beside =
    lists[0] === undefined ? null : (({ items: _items, next_cursor: _next, ...rest }) => rest)(lists[0]);
  const isReading = useRef(false);
  const [isAsked, setAsked] = useState(false);
  async function more(): Promise<void> {
    if (isReading.current || !query.hasNextPage) return;
    isReading.current = true;
    setAsked(true);
    try {
      // To ask for the next page stops a refresh that is on its way, and what became old would stay on the page.
      // The answer is there a moment before the cache says that it is.
      while (cache.queries.getQueryState(queryKey)?.fetchStatus === 'fetching')
        await query.refetch({ cancelRefetch: false });
      await query.fetchNextPage({ cancelRefetch: false });
    } finally {
      isReading.current = false;
      setAsked(false);
    }
  }
  return {
    ...read,
    outside,
    items: rows as never,
    beside: beside as never,
    waiting,
    showWaiting,
    hasMore: query.hasNextPage,
    isReadingMore: isAsked || query.isFetchingNextPage,
    moreFault,
    more: () => void more(),
  };
}
