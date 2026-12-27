/**
 * The public scorecard API of the OpenSSF: the score of a repository's security practices and of each check.
 * Chapter 12 section 4.2. It is public, is read with no credential and has no pages. It holds what was last
 * worked out for a repository, and one that it has nothing for is not there, which is an answer.
 *
 * It compares the name letter by letter, while GitHub and GitLab take `Acme/Tool` and `acme/tool` for the
 * same. So "not there" is said of the name as it was written, and only the forge's own spelling, GitHub's
 * `full_name`, tells that a repository was never looked at.
 *
 * https://api.scorecard.dev and https://github.com/ossf/scorecard#scorecard-rest-api
 */
import { z } from 'zod';
import { type ConnectorContext, defineConnector, read } from '../../core/adapter.ts';
import { isConnectorError } from '../../core/errors.ts';

const provider = 'security_scorecard';
const api = 'https://api.scorecard.dev';
const capability = 'scorecard.read';

/** The hosts whose repositories the service looks at. */
const forges = ['github.com', 'gitlab.com'];
const part = /^(?!\.{1,2}$)[\w.-]+$/;

/**
 * `owner/name`, `github.com/owner/name` or the address of the repository, as a product's source has it. The
 * service has one address for an owner and a name, so a GitLab project in a subgroup cannot be asked for.
 */
function repositoryOf(given: string): string | null {
  const words = given
    .trim()
    .replace(/^https?:\/\/(?:www\.)?/i, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
    .split('/');
  const named = forges.includes(words[0]?.toLowerCase() ?? '');
  const [host, ...path] = named ? words : ['github.com', ...words];
  if (path.length !== 2 || !path.every((word) => part.test(word))) return null;
  return [host?.toLowerCase(), ...path].join('/');
}

const notOne =
  'This is not a repository on GitHub or GitLab with an owner and a name. The service has no projects in subgroups';

const repository = z
  .string()
  .max(300)
  .transform((given, context) => {
    const found = repositoryOf(given);
    if (found !== null) return found;
    context.addIssue({ code: 'custom', message: notOne });
    return z.NEVER;
  });

const answerSchema = z.object({
  date: z.string(),
  repo: z.object({ name: z.string(), commit: z.string() }),
  scorecard: z.object({ version: z.string() }),
  score: z.number(),
  checks: z.array(
    z.object({
      name: z.string(),
      score: z.number(),
      reason: z.string(),
      documentation: z.object({ url: z.string() }),
    }),
  ),
});

/** The service writes -1 where it could not tell. That is not a score. */
const scoreOf = (given: number) => (given < 0 ? null : given);

export type Scorecard =
  | {
      readonly found: false;
      readonly repository: string;
      /** The service has nothing under this very spelling. Under the forge's own one it may have a score. */
      readonly why: 'nothing_under_this_spelling';
    }
  | {
      readonly found: true;
      readonly repository: string;
      /** When the service worked it out, and at which commit. */
      readonly date: string;
      readonly commit: string;
      readonly scorecard_version: string;
      /** From 0 to 10. */
      readonly score: number | null;
      readonly checks: readonly {
        readonly name: string;
        readonly score: number | null;
        /** Text from outside. */
        readonly reason: string;
        readonly url: string;
      }[];
    };

async function scorecard(context: ConnectorContext, name: string): Promise<Scorecard> {
  try {
    const { body } = await context.http.send({
      url: `${api}/projects/${name.split('/').map(encodeURIComponent).join('/')}`,
      answer: answerSchema,
    });
    return {
      found: true,
      repository: name,
      date: body.date,
      commit: body.repo.commit,
      scorecard_version: body.scorecard.version,
      score: scoreOf(body.score),
      checks: body.checks.map((check) => ({
        name: check.name,
        score: scoreOf(check.score),
        reason: check.reason,
        url: check.documentation.url,
      })),
    };
  } catch (error) {
    if (isConnectorError(error, 'not_found')) {
      return { found: false, repository: name, why: 'nothing_under_this_spelling' };
    }
    throw error;
  }
}

export default defineConnector({
  provider,
  hosts: ['api.scorecard.dev'],
  capabilities: [capability],
  // The service states no limit. Each repository is read once a week.
  limits: [{ name: 'calls', scope: 'app', amount: 60, per_ms: 60_000 }],
  credential_place: 'none',
  connect: { kind: 'none' },
  async check(context) {
    await scorecard(context, 'github.com/ossf/scorecard');
    return { capabilities: { [capability]: { state: 'works' } }, quota_used: null };
  },
  reads: {
    scorecard: read({
      args: z.strictObject({ repository }),
      capability,
      run: (context, args) => scorecard(context, args.repository),
    }),
  },
  writes: {},
});
