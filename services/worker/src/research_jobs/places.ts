/**
 * Which places of the rulebook a finding or a dated change is about. Chapter 16 section 12: an entry is also checked
 * when a finding names the place, and on the day of a dated change.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { day } from './model.ts';

export interface Place {
  readonly id: string;
  readonly name: string;
  readonly url: string | null;
  readonly hosts: readonly string[];
  readonly rule_urls: readonly string[];
  /** The newest check of it that is over. */
  readonly checked_at: Date | null;
}

export async function readPlaces(trx: Trx): Promise<Place[]> {
  const { rows } = await sql<Place>`
    select v.id, v.name, v.url, v.hosts,
      array(select distinct r ->> 'source_url' from jsonb_array_elements(v.rules) r
        where jsonb_typeof(r) = 'object' and r ->> 'source_url' is not null) as rule_urls,
      (select max(c.finished_at) from venue_verifications c where c.venue_id = v.id) as checked_at
    from venues v order by v.is_network desc, v.name, v.id`.execute(trx);
  return rows;
}

export const sayPlaces = (places: readonly Place[]): string =>
  places.map(({ name }) => name).join('\n') || 'There is none.';

/** Why an entry is read again: `venue_verifications.trigger`. */
export const checkReasons = [
  'schedule',
  'removal',
  'account_warning',
  'research_finding',
  'dated_change',
  'report',
  'launch',
  'admin',
] as const;
export type CheckReason = (typeof checkReasons)[number];
/** One that was read in the last days is not paid for again because one more page names it. */
const freshDays = 7;

/** Queues a check of each place that is named. Answers how many. */
export async function queueVenueChecks(
  call: PortCall<Trx>,
  names: readonly string[],
  places: readonly Place[],
  trigger: 'research_finding' | 'dated_change',
): Promise<number> {
  const named = new Set(names.map((name) => name.trim().toLowerCase()));
  const since = call.clock.now().getTime() - freshDays * day;
  const due = places.filter(
    ({ name, checked_at }) =>
      named.has(name.toLowerCase()) &&
      (trigger === 'dated_change' || checked_at === null || checked_at.getTime() < since),
  );
  for (const { id } of due) {
    await call.enqueue({
      kind: 'research.verify',
      payload: { venue_id: id, trigger },
      key: `research.verify:${id}`,
    });
  }
  return due.length;
}

const hostOf = (url: string): string => URL.parse(url)?.hostname.replace(/^www\./, '') ?? '';
const isIn = (words: string, name: string): boolean => {
  const plain = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  return plain(name).trim() !== '' && plain(words).includes(plain(name));
};

/**
 * The places that depend on a dated change. The design keeps no link between the two, so a place depends on it where
 * the title names the place, or where the change is announced on a page or a host of the place itself.
 */
export function placesOfChange(
  { title, urls }: { readonly title: string; readonly urls: readonly string[] },
  places: readonly Place[],
): Place[] {
  const hosts = new Set(urls.map(hostOf));
  return places.filter(
    ({ name, hosts: own, rule_urls }) =>
      isIn(title, name) ||
      own.some((host) => hosts.has(host.replace(/^www\./, ''))) ||
      rule_urls.some((url) => urls.includes(url)),
  );
}

/** The titles and pages of the changes that are still ahead. */
export async function changesAhead(trx: Trx): Promise<{ title: string; urls: string[] }[]> {
  const { rows } = await sql<{ title: string; urls: string[] }>`
    select k.title, array(select s.url from knowledge_sources s where s.item_id = k.id) as urls
    from knowledge_items k where k.kind = 'dated_change' and k.state <> 'retired'
      and k.effective_on > (app.now() at time zone 'UTC')::date order by k.id`.execute(trx);
  return rows;
}
