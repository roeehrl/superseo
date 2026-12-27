/** The first answer to people from outside, and who came back: chapter 12 section 7. */
import { type MetricEntry, metrics } from '@superseo/api-contract/manifest/metrics';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Asks, RepositoryToRead } from '../src/github_jobs/reading.ts';
import { type Thread, wholeThreads } from '../src/github_jobs/threads.ts';

/** Whether the catalog has the lines of these numbers. */
const catalog = vi.hoisted(() => ({ has: true }));
vi.mock('@superseo/api-contract/manifest/metrics', async (load) => {
  const real = await load<{ metricOfKey(key: string): MetricEntry | undefined }>();
  return {
    ...real,
    metricOfKey: (key: string) => (catalog.has ? (real.metricOfKey(key) ?? { key }) : undefined),
  };
});
const { cameBackPoints, responsePoints } = await import('../src/github_jobs/people.ts');
afterEach(() => {
  catalog.has = true;
});

const thread = (number: number, more: Partial<Thread> = {}): Thread =>
  ({
    kind: 'issue',
    number,
    author: 'jane',
    author_is_bot: false,
    is_outside: true,
    comments: 1,
    created_at: '2027-01-10T08:00:00Z',
    ...more,
  }) as Thread;
const comment = (more: object) => ({
  kind: 'comment',
  url: 'https://github.com/codonic/pad/issues/1#issuecomment-1',
  body: 'Hello',
  decision: null,
  author: 'mona',
  author_is_bot: false,
  is_outside: false,
  created_at: '2027-01-10T20:30:00Z',
  ...more,
});

/** `measured`: the threads whose first answer is in the database already. */
function reading(comments: readonly object[], measured: readonly string[] = []) {
  const asked: string[] = [];
  const ask = async (method: string, args: Record<string, unknown>) => {
    asked.push(`${method} ${args.number}`);
    return { ...thread(Number(args.number)), comments };
  };
  const at = {
    ctx: { inOrg: async () => new Set(measured) },
    org_id: 'codonic',
    product_id: 'pad',
    repository: 'codonic/pad',
    ask,
  } as unknown as RepositoryToRead;
  return { at, asked, look: wholeThreads(at as unknown as Asks & { repository: string }) };
}

test('the catalog is the real one beside what is added to it', () =>
  expect(metrics.length).toBeGreaterThan(0));

describe('the first answer', () => {
  test('is the hours to the first comment of a member, and is read once', async () => {
    const { at, asked, look } = reading(
      [
        comment({ author: 'omar', is_outside: true, created_at: '2027-01-10T09:00:00Z' }),
        comment({ author: 'ci', author_is_bot: true, created_at: '2027-01-10T09:30:00Z' }),
        comment({}),
        comment({ created_at: '2027-01-11T20:30:00Z' }),
      ],
      ['3'],
    );
    const threads = [
      thread(1),
      thread(2, { comments: 0 }),
      thread(3),
      thread(4, { is_outside: false }),
      thread(5, { kind: 'discussion' }),
    ];
    await look(thread(1));
    expect(await responsePoints(at, threads, look)).toEqual([
      {
        metric: 'github.first_response_hours',
        day: '2027-01-10',
        value: '12.50',
        dimensions: { repository: 'codonic/pad', thread: 1 },
      },
    ]);
    expect(asked).toEqual(['issue 1']);
  });

  test('of a thread that nobody of the team answered is no number', async () => {
    const { at, look } = reading([comment({ is_outside: true, author: 'omar' })]);
    expect(await responsePoints(at, [thread(1)], look)).toEqual([]);
  });

  test('is not asked for while the catalog has no line for it', async () => {
    catalog.has = false;
    const { at, asked, look } = reading([comment({})]);
    expect(await responsePoints(at, [thread(1)], look)).toEqual([]);
    expect(cameBackPoints('codonic/pad', [thread(1)], '2027-01-12')).toEqual([]);
    expect(asked).toEqual([]);
  });
});

test('who came back is counted in both windows, and named in neither', () => {
  const threads = [
    thread(1, { created_at: '2027-01-02T08:00:00Z' }),
    thread(2, { created_at: '2027-01-03T08:00:00Z' }),
    thread(3, { author: 'omar', created_at: '2026-11-02T08:00:00Z' }),
    thread(4, { author: 'omar', kind: 'pull_request' }),
    thread(5, { author: 'once' }),
    thread(6, { author: 'mona', is_outside: false }),
    thread(7, { author: 'mona', is_outside: false }),
    thread(8, { author: 'early', created_at: '2026-01-02T08:00:00Z' }),
    thread(9, { author: 'early' }),
  ];
  const points = cameBackPoints('codonic/pad', threads, '2027-01-12');
  expect(points).toEqual([
    {
      metric: 'github.returning_people_28d',
      day: '2027-01-12',
      value: 1,
      dimensions: { repository: 'codonic/pad' },
    },
    {
      metric: 'github.returning_people_90d',
      day: '2027-01-12',
      value: 2,
      dimensions: { repository: 'codonic/pad' },
    },
  ]);
  expect(JSON.stringify(points)).not.toContain('jane');
});
