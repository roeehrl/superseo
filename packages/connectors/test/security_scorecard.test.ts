import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import { createContext, createMintCache } from '../src/core/context.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/security_scorecard/index.ts';

const projects = 'https://api.scorecard.dev/projects';

const recording = (name: string, url: string, json: unknown, status = 200): Recording => ({
  provider: 'security_scorecard',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://github.com/ossf/scorecard#scorecard-rest-api',
  exchanges: [
    {
      request: { method: 'GET', url },
      response: { status, headers: { 'content-type': 'application/json' }, json },
    },
  ],
});

const documentation = (anchor: string) => ({
  url: `https://github.com/ossf/scorecard/blob/abc123/docs/checks.md#${anchor}`,
  short: 'What the check looks at.',
});
const answer = {
  date: '2027-01-11T01:38:13Z',
  repo: { name: 'github.com/acme/tool', commit: 'c138c5e688a98b67da39a3bbd54c3289513d4f95' },
  scorecard: { version: 'v5.7.0', commit: 'd7552fb3cdc05e9f6426177d3328887304fce554' },
  score: 6.4,
  checks: [
    {
      name: 'Security-Policy',
      score: 10,
      reason: 'security policy file detected',
      details: ['Info: security policy file detected: SECURITY.md:1'],
      documentation: documentation('security-policy'),
    },
    {
      name: 'Signed-Releases',
      score: -1,
      reason: 'no releases found',
      details: null,
      documentation: documentation('signed-releases'),
    },
  ],
};

describeConnector(connector, {
  credential: null,
  check: {
    recording: recording('a repository that is there', `${projects}/github.com/ossf/scorecard`, answer),
    works: ['scorecard.read'],
  },
  reads: {
    scorecard: {
      args: { repository: 'https://github.com/acme/tool.git' },
      recording: recording('a score', `${projects}/github.com/acme/tool`, answer),
      answer: {
        found: true,
        repository: 'github.com/acme/tool',
        date: '2027-01-11T01:38:13Z',
        commit: 'c138c5e688a98b67da39a3bbd54c3289513d4f95',
        scorecard_version: 'v5.7.0',
        score: 6.4,
        checks: [
          {
            name: 'Security-Policy',
            score: 10,
            reason: 'security policy file detected',
            url: documentation('security-policy').url,
          },
          {
            name: 'Signed-Releases',
            score: null,
            reason: 'no releases found',
            url: documentation('signed-releases').url,
          },
        ],
      },
      needs: ['date', 'repo.commit', 'score', 'checks', 'checks.0.score', 'checks.0.documentation'],
    },
  },
  writes: {},
});

describe('a repository', () => {
  const { args, run } = connector.reads.scorecard;

  test.each([
    ['acme/tool', 'github.com/acme/tool'],
    ['github.com/acme/tool/', 'github.com/acme/tool'],
    ['https://gitlab.com/group/tool', 'gitlab.com/group/tool'],
    // The spelling stays: the service tells one from another.
    ['https://GitHub.com/Acme/Tool', 'github.com/Acme/Tool'],
  ])('%s is read as %s', (given, repository) => {
    expect(args.parse({ repository: given })).toEqual({ repository });
  });

  test.each(['tool', 'acme/tool/extra', 'acme/..', 'https://example.com/acme/tool', 'acme/tool?x=1'])(
    '%s is refused',
    (given) => {
      expect(args.safeParse({ repository: given }).success).toBe(false);
    },
  );

  test.each(['https://gitlab.com/group/sub/tool', 'gitlab.com/group/tool/badge'])(
    '%s is in a subgroup, which the service has no address for',
    (given) => {
      const parsed = args.safeParse({ repository: given });
      expect(parsed.error?.issues[0]?.message).toContain('no projects in subgroups');
    },
  );

  test('that the service has nothing for is an answer, of the name as it is spelled', async () => {
    const clock = createTestClock();
    const played = replay(recording('not there', `${projects}/github.com/acme/new`, '', 404));
    const { context } = createContext(
      {
        fetch: played.fetch,
        rates: { take: async () => ({ ok: true }) },
        clock,
        ids: createTestIds(),
        mints: createMintCache(),
      },
      connector,
      { orgId: 'a0000000-0000-4000-8000-000000000000' },
    );
    expect(await drive(clock, run(context, args.parse({ repository: 'acme/new' })))).toEqual({
      found: false,
      repository: 'github.com/acme/new',
      why: 'nothing_under_this_spelling',
    });
  });
});
