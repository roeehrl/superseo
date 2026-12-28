/**
 * The public security scorecard of a repository. Chapter 12 section 4.2. Weekly, and kept as the check `scorecard` of
 * the repository. No study shows that the score changes adoption, so it is a note and never a serious finding.
 *
 * The scorecard is read with no connection, and only for a repository that the GitHub App sees: the public service
 * asks for the name with the very capitals that GitHub writes.
 */
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { keepCheck } from '../github_jobs/findings.ts';
import { asksOf, type RepositoryPayload, readRepository, repositoryPayload } from '../github_jobs/reading.ts';

const scorecardShape = z.discriminatedUnion('found', [
  z.object({ found: z.literal(false) }),
  z.object({
    found: z.literal(true),
    date: z.string(),
    score: z.number().nullable(),
    checks: z.array(z.object({ name: z.string(), score: z.number().nullable(), reason: z.string() })),
  }),
]);

/** Each check is from 0 to 10. One without a score could not be told, and is no failure. */
const best = 10;
const quoteMost = 2_000;

export default defineJob<RepositoryPayload>({
  kind: 'collect.security_scorecard',
  payload: repositoryPayload,
  run: (ctx, payload) =>
    readRepository(ctx, payload, async (at) => {
      const { repository } = at;
      const { ask } = asksOf(ctx, at.org_id, {
        provider: 'security_scorecard',
        connection_id: null,
        keep_raw: false,
      });
      const card = await ask('scorecard', { repository }, scorecardShape);
      const address = `https://scorecard.dev/viewer/?uri=github.com/${repository}`;
      const check = { check: 'scorecard', severity: 'note', address } as const;
      await ctx.inOrg(at.org_id, async (call) => {
        if (!card.found) {
          await keepCheck(call, at, {
            ...check,
            result: 'could_not_check',
            result_reason: 'The public service never looked at this repository',
            what: 'There is no public scorecard of the repository.',
            passage: null,
            fix: null,
          });
          return;
        }
        const short = card.checks.filter(({ score }) => score !== null && score < best);
        const total = card.score === null ? 'no score' : `a score of ${card.score} of ${best}`;
        const quote = short.map(({ name, score, reason }) => `${name}, ${score} of ${best}: ${reason}`);
        await keepCheck(call, at, {
          ...check,
          result: short.length === 0 ? 'pass' : 'warn',
          what: `The scorecard of ${card.date} gives the repository ${total}. ${short.length} of its ${card.checks.length} checks are below ${best}.`,
          passage:
            short.length === 0
              ? null
              : { quote: quote.join('\n').slice(0, quoteMost), from: 'OpenSSF Scorecard', source: address },
          fix: short.length === 0 ? null : 'person',
        });
      });
      return undefined;
    }),
});
