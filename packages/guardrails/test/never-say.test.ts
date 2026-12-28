import { readFileSync } from 'node:fs';
import type { Trademark } from '@superseo/api-contract/ops';
import { describe, expect, test } from 'vitest';
import { change, post, site } from '../cases/given.ts';
import { checkNeverSay } from '../src/checks/never-say.ts';

const trademarks = JSON.parse(
  readFileSync(new URL('../../../knowledge/lists/trademarks.json', import.meta.url), 'utf8'),
) as Trademark[];

const spellingFlags = (body: string) =>
  checkNeverSay(change(post, { trademarks, version: { body } })).flags.filter(
    ({ flag }) => flag === 'trademark_spelling',
  );

describe('never-say trademark spelling regressions', () => {
  test.each([
    ['multi-word mark across comma', 'Open the app, store your notes'],
    ['multi-word mark across brackets', 'Open the app (store your notes)'],
    ['multi-word mark across full stop', 'Open the app. Store your notes'],
    ['plural lowercase multi-word mark', 'We list it in the major app stores.'],
    ['singular lowercase multi-word mark', 'Search the app store for it.'],
    ['HTML tag with attributes', '<img class="iphone-frame" src="/img/app-store.svg">'],
    ['file paths and trailing-slash directory', 'Set it in ios/App.swift and macos/'],
    ['fenced code block', 'Run:\n```sh\nnpm install -g vst\ngithub: x\n```'],
    ['inline code', 'Run `npm install -g vst` and set `github: x`.'],
    ['lowercase multi-word protocol name', 'A model context protocol server.'],
    ['code identifiers', 'Read github_token and config.iphone before starting.'],
  ])('passes: %s', (_, body) => {
    expect(spellingFlags(body)).toEqual([]);
  });

  test('fails on single mixed-case trademarks in prose', () => {
    const found = spellingFlags('It runs on github and iphone.').map(({ words }) => words);
    expect(found).toContain('github');
    expect(found).toContain('iphone');
    expect(found).toHaveLength(2);
  });

  test('keeps flagging prose after a fenced code block', () => {
    const found = spellingFlags('```sh\nnpm install -g vst\n```\nIt runs on github.').map(
      ({ words }) => words,
    );
    expect(found).toEqual(['github']);
  });

  test('does not blank Markdown emphasis as an identifier', () => {
    const found = spellingFlags('It runs on _github_ and _iphone_.').map(({ words }) => words);
    expect(found).toContain('github');
    expect(found).toContain('iphone');
  });

  test('skips non-page files and checks page files', () => {
    const nonPage = checkNeverSay(
      change(site, {
        trademarks,
        draft: { title: '' },
        version: {
          body: null,
          change_set: [
            { path: 'ios/App.swift', before: null, after: 'let github = "iphone"\n' },
            { path: 'src/config.ts', before: null, after: 'export const vst = true;\n' },
          ],
        },
      }),
    ).flags.filter(({ flag }) => flag === 'trademark_spelling');
    expect(nonPage).toEqual([]);

    const page = checkNeverSay(
      change(site, {
        trademarks,
        draft: { title: '' },
        version: {
          body: null,
          change_set: [
            { path: 'src/pages/index.html', before: null, after: '<p>It runs on github and iphone.</p>' },
          ],
        },
      }),
    ).flags.filter(({ flag }) => flag === 'trademark_spelling');
    expect(page.map(({ words }) => words)).toEqual(expect.arrayContaining(['github', 'iphone']));
  });

  test('does not match multi-word marks across commas in keyword fields', () => {
    const result = checkNeverSay(
      change(post, {
        surface: 'store',
        trademarks,
        draft: { title: '' },
        version: { body: null, fields: { keywords: 'app,store' } },
      }),
    );
    expect(result.flags.filter(({ flag }) => flag === 'trademark_forbidden_here')).toEqual([]);
  });
});
