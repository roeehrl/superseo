import type { Entry } from '@superseo/api/venues';
import { describe, expect, test } from 'vitest';
import { pagesOfPlace } from '../src/research_jobs/evidence.ts';
import { whyNot } from '../src/research_jobs/lesson.ts';
import { tellingNames } from '../src/research_jobs/names.ts';

describe('the words by which somebody could know an organization', () => {
  test.each([
    ['https://github.com/zorblatt-labs/quillbits', ['zorblatt-labs', 'quillbits'], ['github', 'github.com']],
    [
      'https://play.google.com/store/apps/details?id=com.quillfox.reader',
      ['quillfox'],
      ['google', 'details'],
    ],
    ['https://www.npmjs.com/package/@zorblatt/quill', ['zorblatt', 'quill'], ['npmjs', 'package']],
    ['https://zorblatt.github.io/docs', ['zorblatt'], ['github', 'docs']],
    ['https://www.quillfox.co.uk/pricing', ['quillfox', 'quillfox.co.uk'], ['co', 'pricing']],
    ['hello@quillfox.app', ['quillfox', 'quillfox.app'], ['hello']],
    ['nora.lind@gmail.com', ['nora.lind'], ['gmail', 'gmail.com']],
    ['@nora_builds', ['nora_builds'], []],
    ['zorblatt-labs/quillbits', ['zorblatt-labs', 'quillbits'], []],
  ])('%s', (given, telling, silent) => {
    const names = tellingNames(given, []);
    expect(names).toEqual(expect.arrayContaining(telling));
    for (const word of silent) expect(names).not.toContain(word);
  });

  test('the sentence is held back for a place as well as for a name, and C# is no channel', () => {
    const known = { names: ['quillbits'], communities: ['Harbour Makers'], facts: [] };
    expect(whyNot('Answers in Harbour Makers stay up.', known)).toContain('community');
    expect(whyNot('Answers in r/makers stay up.', known)).toContain('community');
    expect(whyNot('Answers about Quillbits stay up.', known)).not.toBeNull();
    expect(whyNot('Answers with an example in C# stay up.', known)).toBeNull();
    expect(whyNot('Answers on Reddit and/or Bluesky stay up.', known)).toBeNull();
  });
});

describe('the pages that say what holds in a place', () => {
  const place = (values: object, hosts: readonly string[] = []) =>
    pagesOfPlace(
      {
        network: 'forum',
        community: null,
        url: 'https://forum.example/',
        hosts: ['forum.example'],
        rules: [],
        listen_route: 'by_hand',
        post_route: 'by_hand',
        reply_route: 'by_hand',
        ...values,
      } as unknown as Entry,
      hosts,
    );

  test('its address, its rules pages and its help are its own, and a page of a member is not', () => {
    const { counts } = place({ rules: [{ text: 'Be kind.', source_url: 'https://forum.example/t/12' }] });
    for (const url of [
      'https://www.forum.example',
      'https://forum.example/t/12/',
      'https://forum.example/guidelines',
      'https://help.forum.example/posting',
    ]) {
      expect(counts(url), url).toBe(true);
    }
    for (const url of [
      'https://forum.example/t/13',
      'https://somebody.forum.example/rules',
      'https://forum.example.evil.test/rules',
      'https://evilforum.example/rules',
    ]) {
      expect(counts(url), url).toBe(false);
    }
  });

  test('where names come first, `/rules` may be anybody', () => {
    const { counts } = place({ network: 'x', url: 'https://x.com', hosts: ['x.com'] });
    expect(counts('https://x.com/rules')).toBe(false);
    expect(counts('https://docs.x.com/limits')).toBe(true);
  });

  test('the documents of the provider count for a route by its API alone', () => {
    const url = 'https://atproto.com/specs/record-key';
    const bluesky = { network: 'bluesky', url: 'https://bsky.app', hosts: ['bsky.app'] };
    expect(place({ ...bluesky, post_route: 'api' }).counts(url)).toBe(true);
    expect(place(bluesky).counts(url)).toBe(false);
  });

  test('a community has the rules pages under its own address', () => {
    const { counts, own } = place({ network: 'reddit', community: 'r/quill', url: null, hosts: [] }, [
      'reddit.com',
    ]);
    expect(own).toEqual(['https://reddit.com/r/quill/about/rules', 'https://reddit.com/r/quill']);
    expect(counts('https://www.reddit.com/r/quill/about/rules')).toBe(true);
    expect(counts('https://www.reddit.com/r/quill/comments/1/rules')).toBe(false);
    expect(counts('https://www.reddit.com/r/other/about/rules')).toBe(false);
  });
});
