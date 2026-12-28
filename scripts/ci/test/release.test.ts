import { describe, expect, test } from 'vitest';
import { type Job, needProblems, repeated } from '../attempts.ts';
import { judge, migrationProblems } from '../breaking.ts';
import { actionProblems, imageProblems, workflowProblems } from '../pins.ts';

describe('what breaks a caller', () => {
  const line = 'main fact.get answer.note: the field is gone';
  const mark = { line, since: 'release/2027-03-01', why: 'It is `text` since then' };
  const isReleased = (name: string) => name === mark.since;

  test('is not allowed without a mark, and is with one that names a release that is out', () => {
    expect(judge([line], [], isReleased).problems).toHaveLength(1);
    expect(judge([line], [mark], isReleased)).toMatchObject({
      problems: [],
      notes: [expect.stringContaining('on purpose')],
    });
  });
  test('is not allowed in the same release as the new, nor without a reason', () => {
    expect(judge([line], [{ ...mark, since: 'release/2027-09-01' }], isReleased).problems[0]).toContain(
      'no release that is out',
    );
    expect(judge([line], [{ ...mark, why: ' ' }], isReleased).problems[0]).toContain('without a reason');
  });
  test('says which marks are of no use any more', () => {
    expect(judge([], [mark], isReleased)).toMatchObject({
      problems: [],
      notes: [expect.stringContaining('Take it out')],
    });
  });
});

describe('a migration', () => {
  const before = ['0010_tenancy.sql', '0900_fks.sql'];
  const added = (text: string, name = '1000_new.sql') =>
    migrationProblems([{ state: 'A', name, text }], before);

  test('that was merged is never changed', () => {
    for (const state of ['M', 'D']) {
      expect(migrationProblems([{ state, name: '0010_tenancy.sql', text: '' }], before)).toHaveLength(1);
    }
  });
  test('comes after those that were merged', () => {
    expect(added('select 1;', '0500_late.sql')[0]).toContain('Give it a later number');
  });
  test.each([
    'drop table leads;',
    'alter table leads drop column note;',
    'alter table leads alter column size type bigint;',
    'update leads set note = null;',
    'select 1;\ndelete from leads;',
    'truncate leads;',
  ])('that destroys data says so: %s', (text) => {
    expect(added(text)[0]).toContain('-- destructive');
    expect(added(`-- destructive\n${text}`)).toEqual([]);
  });
  test.each([
    'create function f() returns void language sql as $$ delete from leads; $$;',
    '-- It does not update leads\nalter table leads add column note text;',
    "comment on table leads is 'drop table';",
    'create table a (id uuid references b (id) on delete cascade);',
    'create trigger t before update on leads for each row execute function f();',
    'alter table leads drop constraint leads_state_check;',
  ])('that destroys nothing need not: %s', (text) => {
    expect(added(text)).toEqual([]);
  });
  test('is left alone while none was merged', () => {
    expect(migrationProblems([{ state: 'A', name: '0001_base.sql', text: 'drop table a;' }], [])).toEqual([]);
  });
});

describe('what is named exactly', () => {
  const commit = 'a'.repeat(40);

  test('an action has its commit and its version', () => {
    expect(
      actionProblems(
        'a.yml',
        `      - uses: actions/checkout@${commit} # v7.0.1\n      - uses: ./scripts/ci/setup`,
      ),
    ).toEqual([]);
    expect(actionProblems('a.yml', '      - uses: actions/checkout@v7')).toHaveLength(1);
    expect(actionProblems('a.yml', `        uses: actions/checkout@${commit}`)).toHaveLength(1);
  });
  test('a workflow begins with no rights and leaves no token behind', () => {
    const checkout = (body: string) =>
      `permissions: {}\n    steps:\n      - uses: actions/checkout@${commit} # v7.0.1\n        with:\n          ${body}\n`;
    expect(workflowProblems('a.yml', checkout('persist-credentials: false'))).toEqual([]);
    expect(workflowProblems('a.yml', checkout('fetch-depth: 0'))).toHaveLength(1);
    expect(workflowProblems('a.yml', 'permissions: write-all\non: pull_request_target\n')).toHaveLength(2);
  });
  test('an image has its digest', () => {
    const digest = `@sha256:${'b'.repeat(64)}`;
    const file = (text: string) => imageProblems('infra/images/app/Dockerfile', text);
    expect(
      file(
        `ARG NODE=node:22${digest}\nFROM \${NODE} AS base\nFROM base\nFROM --platform=linux/amd64 debian:13${digest}`,
      ),
    ).toEqual([]);
    expect(file(`ARG NODE=node:22\nFROM \${NODE} AS base`)).toEqual([expect.stringContaining('node:22')]);
    expect(
      imageProblems('infra/compose.yml', `    image: \${REGISTRY}/app@\${APP_DIGEST:?}\n    image: caddy:2`),
    ).toHaveLength(1);
  });
});

describe('a run that is run again', () => {
  const job = (name: string, conclusion: string, step = 'Test'): Job => ({
    name,
    conclusion,
    steps: [{ name: step, conclusion }],
  });

  test('records what had failed, and gives isolation no second chance', () => {
    expect(
      repeated([
        [job('Screens', 'failure'), job('Worker', 'success')],
        [job('Checks / Isolation, policies', 'failure')],
      ]),
    ).toEqual({
      faults: ['Checks / Isolation, policies', 'Screens'],
      refused: ['Checks / Isolation, policies'],
    });
  });
  test('holds nothing against a job that broke off before its tests', () => {
    expect(repeated([[job('Isolation', 'failure', 'PostgreSQL and Redis')]]).refused).toEqual([]);
  });
  test('needs every job, but for those that may be skipped', () => {
    const needs = {
      test: { result: 'success' },
      rules: { result: 'cancelled' },
      evaluate: { result: 'skipped' },
    };
    expect(needProblems(needs, ['evaluate'])).toEqual(['rules: cancelled']);
    expect(needProblems(needs, [])).toHaveLength(2);
    expect(needProblems({ evaluate: { result: 'failure' } }, ['evaluate'])).toHaveLength(1);
  });
});
