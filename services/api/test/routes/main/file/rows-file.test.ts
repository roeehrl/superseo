/** The file that a READ answers with its rows. Chapter 20 sections 3 and 5. */
import type { ApiCaller } from '@superseo/api-contract/ports';
import { createTestClock } from '@superseo/testing';
import { createFakeFiles } from '@superseo/testing/fakes/files';
import { codonic, people } from '@superseo/testing/world';
import { beforeEach, expect, test } from 'vitest';
import type { ReadContext } from '../../../../src/context.ts';
import { mostRowsInFile, rowsAsFile, writeRows } from '../../../../src/domain/org_data/rows-file.ts';

interface Row {
  readonly name: string;
  readonly visits: bigint | null;
  readonly at: Date;
  readonly tags: readonly string[];
}
const columns = [
  { key: 'name', of: (row: Row) => row.name },
  { key: 'visits', of: (row: Row) => row.visits },
  { key: 'at', of: (row: Row) => row.at },
  { key: 'tags', of: (row: Row) => row.tags },
];
const at = new Date('2027-01-12T09:00:00.000Z');
const rows: Row[] = [
  { name: 'Say "hi", then\nleave', visits: 12n, at, tags: ['a', 'b'] },
  { name: '=1+1', visits: null, at, tags: [] },
];

let clock: ReturnType<typeof createTestClock>;
let files: ReturnType<typeof createFakeFiles>;
const contextOf = (person: { identityId: string; membershipId: string; name: string }) => {
  const caller: ApiCaller = {
    kind: 'person',
    server: 'main',
    channel: 'app',
    identityId: person.identityId,
    name: person.name,
    orgId: codonic.id,
    membershipId: person.membershipId,
    role: 'viewer',
    scopeOrgIds: null,
    sessionId: null,
    signedInAt: clock.now(),
  };
  return { orgId: codonic.id, now: clock.now(), caller, files: files.files } as unknown as ReadContext;
};
beforeEach(() => {
  clock = createTestClock();
  files = createFakeFiles({ clock });
});

test('a CSV has a heading, quotes what needs it, and lets no text run as a formula', () => {
  expect(writeRows({ format: 'csv', columns, rows })).toBe(
    'name,visits,at,tags\r\n' +
      '"Say ""hi"", then\nleave",12,2027-01-12T09:00:00.000Z,"[""a"",""b""]"\r\n' +
      "'=1+1,,2027-01-12T09:00:00.000Z,[]\r\n",
  );
  expect(writeRows({ format: 'csv', columns, rows: [] })).toBe('name,visits,at,tags\r\n');
});

test('JSON is one array of objects', () => {
  expect(JSON.parse(writeRows({ format: 'json', columns, rows }))).toEqual([
    { name: rows[0]?.name, visits: 12, at: at.toISOString(), tags: ['a', 'b'] },
    { name: '=1+1', visits: null, at: at.toISOString(), tags: [] },
  ]);
});

test('the answer has a link to the very bytes, for five minutes', async () => {
  const file = { name: 'rows', format: 'csv', columns, rows } as const;
  const made = await rowsAsFile(contextOf(people.sam), file);
  const text = writeRows(file);
  expect(made).toMatchObject({
    name: 'rows-2027-01-12.csv',
    content_type: 'text/csv; charset=utf-8',
    size_bytes: Buffer.byteLength(text),
    row_count: 2,
    link_expires_at: new Date(clock.now().getTime() + 300_000),
  });
  expect(await (await files.fetch(String(made.link))).text()).toBe(text);
  // The bytes stand under the organization, and another person's are not the same object.
  await rowsAsFile(contextOf(people.lin), file);
  await rowsAsFile(contextOf(people.lin), file);
  const keys = [...files.kept.keys()];
  expect(keys).toHaveLength(2);
  for (const key of keys) expect(key).toMatch(new RegExp(`^org/${codonic.id}/read/[0-9a-f]{64}\\.csv$`));
});

test('refuses more rows than one file holds', async () => {
  const many = Array.from({ length: mostRowsInFile + 1 }, () => rows[1] as Row);
  await expect(
    rowsAsFile(contextOf(people.sam), { name: 'rows', format: 'json', columns, rows: many }),
  ).rejects.toMatchObject({ refusal: { reason: 'limit' } });
  expect([...files.kept.keys()]).toHaveLength(0);
});
