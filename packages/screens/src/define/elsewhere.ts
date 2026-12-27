/**
 * A link to a record of another organization of the person. Chapter 18a section 4: "Record ids are unique across
 * organizations. A link to a record of another organization the person belongs to switches to it and says so."
 */
import type { InfiniteData, Query } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { Reading } from '../data/cache.ts';
import { isRecordId, type RawParams } from './address.ts';
import type { ScreenInfo } from './app.ts';
import { useEngine } from './engine.ts';

/** The record in the path. A product has a key there, which another organization may use for one of its own. */
const recordIn = (screen: ScreenInfo, raw: RawParams): string | null =>
  screen.params
    .filter(({ in: place, type }) => place === 'path' && type === 'id')
    .map(({ name }) => raw[name])
    .find((value) => typeof value === 'string' && isRecordId(value)) as string | null;

/** Whether this question named the record, and the server knows of none. */
function isMissing({ queryKey, state }: Query, recordId: string): boolean {
  const held = state.data as Reading | InfiniteData<Reading> | undefined;
  const answer = held === undefined ? undefined : ('pages' in held ? held.pages[0] : held)?.answer;
  const input: unknown = queryKey[3];
  return (
    answer?.status === 'refused' &&
    answer.refusal.reason === 'not_found' &&
    typeof input === 'object' &&
    input !== null &&
    Object.values(input).includes(recordId)
  );
}

/** Asks once for each record that the page opens, and only after the server refused it here. */
export function useRecordElsewhere(screen: ScreenInfo, raw: RawParams): void {
  const engine = useEngine();
  const recordId = recordIn(screen, raw) ?? null;
  useEffect(() => {
    if (engine.app.server !== 'main' || recordId === null) return;
    const queries = engine.cache.queries.getQueryCache();
    let hasAsked = false;
    const look = (query: Query) => {
      if (hasAsked || !query.isActive() || !isMissing(query, recordId)) return;
      hasAsked = true;
      void engine.followRecord(recordId).catch(() => {});
    };
    for (const query of queries.getAll()) look(query);
    return queries.subscribe(({ query }) => look(query));
  }, [engine, recordId]);
}
