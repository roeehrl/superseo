/**
 * Reads what the install test of a repository said about one release: whether the install line works on macOS, Windows
 * and Linux. Chapter 12 sections 5.3 and 5.6, chapter 19 section 16. The test is a workflow in the customer's own
 * build service, which runs on every release tag.
 *
 * All three pass: the path is `live`, and the tasks that waited for it go on. One fails: the path is `broken`, every
 * task that would send people to it waits, and an `oss.repo_fix` task about the path asks for the fix. What the test
 * printed is kept with the path. It is text from outside, so it stands in no sentence of ours.
 */
import { z } from 'zod';
import { defineJob, later } from '../define.ts';
import { readRepository, repositoryPayload } from '../github_jobs/reading.ts';
import { readReleases } from '../github_jobs/releases.ts';
import {
  keepResult,
  lookAtInstallGates,
  mayReadRuns,
  pathsToTest,
  type RunOfTest,
  resultsOf,
  runsShape,
} from '../models_and_tests_jobs/install-test.ts';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
/** A machine is free in minutes as a rule, so the first two hours are looked at more often. */
const soonFor = 2 * hour;
/** A run of its own machines may stand for days. When it ends after all, its notice queues the job again. */
const waitsFor = 3 * day;
/** A release whose tag started no run by then has a workflow that runs on something else. */
const startsWithin = hour;

const payload = repositoryPayload.extend({ tag: z.string().min(1) });

export default defineJob<z.infer<typeof payload>>({
  kind: 'collect.install_test',
  payload,
  run: (ctx, { tag, ...of }) =>
    readRepository(ctx, of, async (at) => {
      const { org_id, product_id, repository } = at;
      if (!(await mayReadRuns(at))) {
        ctx.log.info({ product_id }, 'The runs of this repository may not be read');
        return undefined;
      }
      if ((await pathsToTest(at)).length === 0) return undefined;
      const answer = await at.ask(
        'workflow_runs',
        { repository, workflow: 'install-test.yml', branch: tag },
        runsShape,
      );
      if (answer === null) {
        ctx.log.info({ product_id }, 'This repository has no install test yet');
        return undefined;
      }
      const now = ctx.clock.now().getTime();
      const run: RunOfTest | undefined = answer.runs[0];
      if (run === undefined) {
        const release = (await readReleases(at, repository, 'newest')).find((one) => one.tag === tag);
        const since = now - Date.parse(release?.published_at ?? '');
        return since < startsWithin
          ? later(new Date(now + 5 * minute), 'The install test has not begun yet')
          : undefined;
      }
      if (run.status !== 'completed') {
        const runsFor = now - Date.parse(run.created_at);
        if (runsFor >= waitsFor) {
          ctx.log.warn({ product_id, tag, run_id: run.id }, 'The install test did not end');
          return undefined;
        }
        return later(new Date(now + (runsFor < soonFor ? 5 * minute : hour)), 'The install test still runs');
      }
      const results = await resultsOf(at, run);
      let isNew = false;
      for (const [path_id, systems] of results) {
        const kept = await ctx.inOrg(org_id, (call) =>
          keepResult(ctx, call, { at, path_id, tag, run, systems }),
        );
        isNew ||= kept;
      }
      await lookAtInstallGates(ctx, { org_id, product_id, tag }, isNew);
      return undefined;
    }),
});
