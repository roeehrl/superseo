/**
 * Views, visitors, clones and cloners of a repository, with the top 10 referrers and paths. Chapter 12
 * section 4.2, chapter 15 sections 4.1 and 7.5. GitHub forgets after 14 days, so each day is read up to 14
 * times, and a day that GitHub corrected is written again.
 *
 * Unique people of one day and unique people of the trailing 14 days are two figures, and the second is not
 * the sum of the first. The plain `github.visitors` of a day is the trailing one as it was read on that day,
 * and that of the day alone has the dimension `span: day`.
 */
import { z } from 'zod';
import { collectNumbers, type Point } from '../collecting/index.ts';
import { settleGithubReferrers } from '../mechanism_checks.ts';

const counts = { count: z.number(), uniques: z.number() };
const perDay = z.object({ ...counts, days: z.array(z.object({ day: z.string(), ...counts })) });
const trafficShape = z.object({
  views: perDay,
  clones: perDay,
  referrers: z.array(z.object({ referrer: z.string(), ...counts })),
  paths: z.array(z.object({ path: z.string(), ...counts })),
});

export default collectNumbers({
  kind: 'collect.github_traffic',
  read: (run) => run.ask('repository_traffic', { repository: run.source.target }, trafficShape),
  points({ views, clones, referrers, paths }, { days: { to: today } }): Point[] {
    const byDay = (from: typeof views, all: string, unique: string): Point[] => [
      ...from.days.flatMap(({ day, count, uniques }, raw_row) => {
        const provisional = day >= today;
        return [
          { metric: all, day, value: count, provisional, raw_row },
          { metric: unique, day, value: uniques, provisional, raw_row, dimensions: { span: 'day' } },
        ];
      }),
      { metric: unique, day: today, value: from.uniques },
    ];
    return [
      ...byDay(views, 'github.views', 'github.visitors'),
      ...byDay(clones, 'github.clones', 'github.cloners'),
      ...referrers.map(({ referrer, count }, raw_row) => ({
        metric: 'github.referrers',
        day: today,
        value: count,
        dimensions: { referrer },
        raw_row,
      })),
      ...paths.map(({ path, count }, raw_row) => ({
        metric: 'github.paths',
        day: today,
        value: count,
        dimensions: { path },
        raw_row,
      })),
    ];
  },
  async also(call, { referrers }, { product_id, days: { to: today } }) {
    await settleGithubReferrers(
      call,
      product_id,
      referrers.map(({ referrer, count }) => ({ referrer, count, day: today })),
    );
  },
});
