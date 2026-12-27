/** The adapters are one set: one way to name an operation, one way to read a list in pages, and a table of them all. */
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { argumentsOf, readmeFile, renderReadme } from '../scripts/readme.ts';
import { loadConnectors } from '../src/core/load.ts';

const connectors = await loadConnectors();
const operations = (kind: 'reads' | 'writes') =>
  connectors.flatMap(({ provider, [kind]: all }) =>
    Object.entries(all).map(([name, { args }]) => ({
      of: `${provider}.${name}`,
      name,
      args: argumentsOf(args),
    })),
  );
const reads = operations('reads');
const writes = operations('writes');

/** The verbs that a write begins with. A new one is added here, and is no other word for one that is here. */
const verbs =
  /^(?:add|archive|cancel|change|clear|close|copy|create|delete|end|finish|label|nominate|open|order|pin|place|publish|remove|reply|reserve|resume|save|send|set|show|start|stop|submit|unpin|update|upload|withdraw)(?:_|$)/;

test('every name is of small letters, and a write begins with a verb where a read does not', () => {
  const names = [...reads, ...writes];
  expect(names.length).toBeGreaterThan(200);
  expect(names.filter(({ name }) => !/^[a-z]+(?:_[a-z0-9]+)*$/.test(name))).toEqual([]);
  expect(writes.filter(({ name }) => !verbs.test(name)).map(({ of }) => of)).toEqual([]);
  // These are paid, and what they order is an answer.
  const orders = reads.filter(({ name }) => verbs.test(name)).map(({ of }) => of);
  expect(orders.sort()).toEqual([
    'keyword_data.start_related',
    'keyword_data.start_volumes',
    'store_rank_vendor.start_reading',
  ]);
});

test('no other word is used for what the networks have in common', () => {
  const others =
    /^(?:search|read_post|get_post|replies|comments|conversation|profile|posts_by|own_posts|post_reply)$/;
  const networks = connectors.filter(({ reads: all }) => Object.hasOwn(all, 'search_posts'));
  expect(networks.length).toBeGreaterThanOrEqual(8);
  const wrong = networks.flatMap(({ provider, reads: all, writes: sent }) =>
    [...Object.keys(all), ...Object.keys(sent)]
      .filter((name) => others.test(name))
      .map((name) => [provider, name]),
  );
  expect(wrong).toEqual([]);
});

test('the place in a list is `cursor`, and never goes by another name', () => {
  // `page` of these two is the address of a page of the site.
  const ofSites = ['bing_webmaster.page_queries', 'bing_webmaster.query_page_history'];
  const places = ['page', 'next', 'next_page', 'from_page', 'page_token', 'offset', 'start_index'];
  const wrong = reads.filter(({ args }) => args.some((name) => places.includes(name))).map(({ of }) => of);
  expect(wrong.sort()).toEqual(ofSites);
  expect(reads.filter(({ args }) => args.includes('cursor')).length).toBeGreaterThan(20);
});

test('a cursor that is left out is the first page', () => {
  for (const { provider, reads: all } of connectors) {
    for (const [name, { args }] of Object.entries(all)) {
      if (!argumentsOf(args).includes('cursor')) continue;
      const issues = args.safeParse({ cursor: 0 }).error?.issues ?? [];
      expect([provider, name, issues.some(({ path }) => path[0] === 'cursor')]).toEqual([
        provider,
        name,
        true,
      ]);
      const missing = args.safeParse({}).error?.issues ?? [];
      expect([provider, name, missing.some(({ path }) => path[0] === 'cursor')]).toEqual([
        provider,
        name,
        false,
      ]);
    }
  }
});

test('the table of the providers is as the generator writes it', async () => {
  const now = readFileSync(readmeFile, 'utf8');
  expect(now).toBe(await renderReadme(now));
  for (const { provider } of connectors) expect(now).toContain(`<br>\`${provider}\``);
});
