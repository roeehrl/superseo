/**
 * What a registry of others asks of a project before it takes it in: chapter 12 sections 2 (row 5) and 5.3. A path
 * into one waits as `gate_not_met` until the numbers of the repository reach the bar, and is planned from then on.
 * What no number says, such as the licence or whether it is an app bundle, is for whoever prepares the manifest.
 */
import type { InstallPathKind } from '@superseo/api-contract/ops/main/source';
import { type RawBuilder, sql } from 'kysely';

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
