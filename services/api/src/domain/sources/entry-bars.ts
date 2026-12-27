/**
 * What a registry of others asks of a project before it takes it in: chapter 12 sections 2 (row 5) and 5.3. A path
 * into one waits as `gate_not_met` until the numbers of the repository reach the bar, and is planned from then on.
 * What no number says, such as the licence or whether it is an app bundle, is for whoever prepares the manifest.
 */
import type { GateStanding } from '@superseo/api-contract/ops';
import type { InstallPathKind } from '@superseo/api-contract/ops/main/source';
import type { Trx } from '@superseo/db';
import { type RawBuilder, sql } from 'kysely';
import { addDays } from '../release/zone.ts';

interface Bar {
  readonly kind: InstallPathKind;
  readonly stars: number;
  readonly forks: number;
  /** One of the two numbers is enough, or both are asked for. */
  readonly needs: 'either' | 'both';
  readonly days_old: number;
}

/** The person who opens the pull request is the maker, of whom Homebrew asks three times as much. */
const bars: readonly Bar[] = [
  { kind: 'homebrew_core', stars: 225, forks: 90, needs: 'either', days_old: 30 },
  { kind: 'scoop_main', stars: 500, forks: 150, needs: 'both', days_old: 0 },
];

/**
 * The paths whose state is not what the newest numbers say, with the state that they get. A repository is as old as
 * the first day that has a number of it, and its history of stars goes back to its first. One that nobody read yet
 * is left as it is.
 */
export const pathsAtOtherBar = (orgId: string, today: string): RawBuilder<unknown> => sql`
  select p.id, n.read_at as due_at, n.to_state
  from install_paths p
    join (values ${sql.join(
      bars.map(
        (bar) =>
          sql`(${bar.kind}::text, ${bar.stars}::int, ${bar.forks}::int, ${bar.needs === 'both'}::boolean, ${bar.days_old}::int)`,
      ),
    )}) as b (kind, stars, forks, needs_both, days_old) on b.kind = p.kind
    cross join lateral (
      select max(s.fetched_at) as read_at,
        (array_agg(s.value order by s.day desc, s.fetched_at desc) filter (where s.metric_key = 'github.stars'))[1]
          as stars,
        (array_agg(s.value order by s.day desc, s.fetched_at desc) filter (where s.metric_key = 'github.forks'))[1]
          as forks,
        min(s.day) as first_day
      from metric_snapshots s where s.org_id = p.org_id and s.product_id = p.product_id
        and s.source = 'github' and s.metric_key in ('github.stars', 'github.forks')) r
    cross join lateral (
      select r.read_at, case when ${today}::date - r.first_day >= b.days_old and case when b.needs_both
          then r.stars >= b.stars and coalesce(r.forks, 0) >= b.forks
          else r.stars >= b.stars or coalesce(r.forks, 0) >= b.forks end
        then 'planned' else 'gate_not_met' end as to_state) n
  where p.org_id = ${orgId} and p.state in ('planned', 'gate_not_met') and r.stars is not null
    and n.to_state <> p.state`;

/** What each registry asks before it takes a project in, in the words of the table of 12 section 5.3. */
const rules: Partial<Record<InstallPathKind, string>> = {
  homebrew_core:
    'A repository of 30 days or more, with 225 stars, 90 forks or 90 watchers where the maker submits it. An open source licence, a stable release with a fixed tag, and no app bundle.',
  scoop_main: 'A well-known developer tool with about 500 stars and 150 forks, and not a windowed app.',
  winget:
    "An installer that runs silently, served from the publisher's own site. A moderator reviews the manifest.",
  npm: 'An account there.',
  pypi: 'An account there.',
  crates: 'An account there.',
};

interface Path {
  readonly id: string;
  readonly product_id: string;
  readonly kind: string;
  readonly state: string;
}
interface Numbers {
  readonly stars: number | null;
  readonly forks: number | null;
  readonly first_day: string | null;
}

const counted = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

function gateOf(bar: Bar, { stars, forks, first_day }: Numbers, today: string): GateStanding | null {
  const says = [
    `${counted(bar.stars, 'star')} ${bar.needs === 'both' ? 'and' : 'or'} ${counted(bar.forks, 'fork')}`,
    ...(bar.days_old === 0 ? [] : [`a repository of ${bar.days_old} days`]),
  ].join(', and ');
  if (stars === null || first_day === null) {
    const needs = 'Nobody has read the numbers of the repository yet.';
    return { says, state: 'unknown', opens_on: null, needs };
  }
  const reached = [stars >= bar.stars, (forks ?? 0) >= bar.forks];
  if (!(bar.needs === 'both' ? reached.every(Boolean) : reached.some(Boolean))) {
    const needs = `It has ${counted(stars, 'star')} and ${counted(forks ?? 0, 'fork')}.`;
    return { says, state: 'blocked_on', opens_on: null, needs };
  }
  const opens_on = addDays(first_day, bar.days_old);
  return opens_on <= today ? null : { says, state: 'blocked_until', opens_on, needs: null };
}

/** The rule of the registry of each path, and what the newest numbers of the repository lack of it. */
export async function barsOf(
  { trx, orgId }: { readonly trx: Trx; readonly orgId: string },
  paths: readonly Path[],
  today: string,
): Promise<(path: Path) => { readonly rule: string | null; readonly gate: GateStanding | null }> {
  const waiting = paths.filter(
    ({ kind, state }) => state !== 'live' && bars.some((bar) => bar.kind === kind),
  );
  const products = [...new Set(waiting.map(({ product_id }) => product_id))];
  const { rows } =
    products.length === 0
      ? { rows: [] }
      : await sql<Numbers & { product_id: string }>`
          select s.product_id,
            (array_agg(s.value order by s.day desc, s.fetched_at desc)
              filter (where s.metric_key = 'github.stars'))[1]::float8 as stars,
            (array_agg(s.value order by s.day desc, s.fetched_at desc)
              filter (where s.metric_key = 'github.forks'))[1]::float8 as forks,
            min(s.day)::text as first_day
          from metric_snapshots s
          where s.org_id = ${orgId} and s.product_id = any(${products}::uuid[]) and s.source = 'github'
            and s.metric_key in ('github.stars', 'github.forks')
          group by s.product_id`.execute(trx);
  return (path) => {
    const rule = rules[path.kind as InstallPathKind] ?? null;
    const bar = waiting.includes(path) ? bars.find(({ kind }) => kind === path.kind) : undefined;
    if (bar === undefined) return { rule, gate: null };
    const numbers = rows.find(({ product_id }) => product_id === path.product_id);
    return { rule, gate: gateOf(bar, numbers ?? { stars: null, forks: null, first_day: null }, today) };
  };
}
