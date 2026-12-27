/** `collect.venue_listing`: chapter 10 section 5.4, chapter 21 section 25. */
import { textOfPage } from '@superseo/api/domain/browser/page-text';
import {
  buildFact,
  buildProduct,
  buildProductProfile,
  buildProductSource,
} from '@superseo/testing/builders/product';
import { buildVenueListing } from '@superseo/testing/builders/search_answers';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { isShown, type ProductToFind, readEntry } from '../src/listening_jobs/listing.ts';
import { venueListings } from '../src/schedule/targets.ts';
import { webPage } from '../src/testing.ts';
import { createWorld, day, org_id, type World } from './listening/world.ts';

let world: World;
let pen: { id: string };
let price: { id: string };
beforeAll(async () => {
  world = await createWorld();
  pen = await buildProduct(world.app.build, { org_id, key: 'pen', name: 'Pen', state: 'planned' });
  await buildProductSource(world.app.build, {
    org_id,
    product_id: pen.id,
    kind: 'site',
    url: 'https://pen.example/',
  });
  await buildProductProfile(world.app.build, {
    org_id,
    product_id: pen.id,
    version: 1,
    state: 'confirmed',
    one_line: 'Drawings that need no connection',
  });
  price = await buildFact(world.app.build, {
    org_id,
    product_id: pen.id,
    statement: 'Pen costs $9 a month.',
    state: 'confirmed',
  });
  await buildFact(world.app.build, {
    org_id,
    product_id: pen.id,
    statement: 'Pen costs $12 a month.',
    state: 'retired',
  });
}, 60_000);
afterAll(() => world?.close());
beforeEach(async () => {
  await world.reset();
  await world.query(sql`delete from venue_listings where org_id = ${org_id}`);
});

const own = 'https://directory.example/apps/pen';
/** A page with less on it is opened in a browser. */
const words = 'The directory shows apps that people made and that others can try. '.repeat(5);
/** An entry of a directory, with what it says of the product for machines. */
const entry = (said: object = {}, body = '<p>Drawings that need no connection</p>') => `<html><head>
  <script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [{ '@type': 'SoftwareApplication', name: 'Pen', ...said }],
  })}</script></head>
  <body><h1>Pen</h1>${body}<p>${words}</p><a href="https://pen.example/?ref=directory">Visit the site</a></body></html>`;
const costs = (amount: string) => ({ offers: { '@type': 'Offer', price: amount, priceCurrency: 'USD' } });

let places = 0;
async function listing(values: object = {}, venue: object = {}) {
  places += 1;
  const place = await world.venue(`directory-${places}`, null, {
    name: 'The directory',
    hosts: ['directory.example'],
    url: 'https://directory.example/',
    ...venue,
  });
  return buildVenueListing(world.app.build, {
    org_id,
    product_id: pen.id,
    venue_id: place.id,
    url: own,
    ...values,
  });
}
const run = (id: string) => world.run('collect.venue_listing', { venue_listing_id: id });
const read = (id: string) => world.one('venue_listings', id);

describe('An entry', () => {
  test('that agrees is listed, from the operation to what the screen shows', async () => {
    const { id } = await listing({ state: 'submitted' });
    world.browser.serve(own, entry(costs('9')));
    await world.app.as.member.ok('venue.listing_check', { listing_id: id });
    expect(world.app.fakes.jobs.of('collect.venue_listing').at(-1)?.payload).toMatchObject({
      venue_listing_id: id,
    });
    expect((await run(id)).at(-1)).toMatchObject({ outcome: 'done' });
    const row = await read(id);
    expect(row).toMatchObject({ state: 'listed', state_reason: null });
    expect(row.checked_at).not.toBeNull();
    expect(row.facts_shown).toMatchObject({
      name: { text: 'Pen', against: 'agrees' },
      one_line: { text: 'Drawings that need no connection', against: 'agrees' },
      price: { text: '9 USD', against: 'agrees', fact_id: price.id },
      site: { against: 'agrees' },
    });
  });

  test('that differs is out of date with what differs, and listed again when it is right', async () => {
    const { id } = await listing({ state: 'absent' });
    world.browser.serve(own, entry({ ...costs('12'), description: 'A pen for everybody' }, ''));
    await run(id);
    const row = await read(id);
    expect(row).toMatchObject({
      state: 'out_of_date',
      state_reason: 'It differs from the fact sheet in the one line and the price.',
      facts_shown: {
        price: { text: '12 USD', against: 'differs', fact_id: price.id },
        one_line: { text: 'A pen for everybody', against: 'differs' },
      },
    });
    await run(id);
    expect(await read(id)).toMatchObject({ state: 'out_of_date' });
    world.browser.serve(own, entry(costs('9')));
    await run(id);
    expect(await read(id)).toMatchObject({ state: 'listed', state_reason: null });
  });

  test('that lost what it says for machines stays out of date with what differed', async () => {
    const { id } = await listing({ state: 'listed' });
    world.browser.serve(own, entry(costs('19')));
    await run(id);
    expect(await read(id)).toMatchObject({ state: 'out_of_date' });
    // The page names no price that anybody could tie to the product now.
    world.browser.serve(
      own,
      `<html><body><h1>Pen</h1><p>Drawings that need no connection</p><p>${words}</p></body></html>`,
    );
    await run(id);
    expect(await read(id)).toMatchObject({
      state: 'out_of_date',
      state_reason: 'It differs from the fact sheet in the price. This time the price could not be compared.',
      facts_shown: { price: { text: '19 USD', against: 'differs', fact_id: price.id } },
    });
    world.browser.serve(own, entry(costs('9')));
    await run(id);
    expect(await read(id)).toMatchObject({ state: 'listed', state_reason: null });
  });

  test('that says a wrong price in its words alone is out of date, by a fetch and in a browser', async () => {
    const fetched = await listing({ state: 'listed' });
    world.browser.serve(
      own,
      `<html><body><h1>Pen</h1><p>Drawings that need no connection</p><p>Price: $19 a month</p><p>${words}</p></body></html>`,
    );
    await run(fetched.id);
    expect(await read(fetched.id)).toMatchObject({
      state: 'out_of_date',
      facts_shown: { price: { text: '$19', against: 'differs', fact_id: price.id } },
    });

    const opened = await listing({ state: 'listed' });
    world.browser.serve(own, webPage(own, 'Forbidden', { status: 403 }));
    let cost = '$19';
    world.browser.answer(() => ({
      url: own,
      title: 'Pen',
      tree: `heading 1 "Pen"\n"Drawings that need no connection"\nrow\n  cell "Price"\n  cell "${cost}"`,
    }));
    const open = async () => {
      await world.worker.add('collect.venue_listing', { org_id, venue_listing_id: opened.id });
      return world.moving(world.browser.workThrough(world.worker));
    };
    expect((await open()).at(-1)).toMatchObject({ outcome: 'done' });
    expect(await read(opened.id)).toMatchObject({
      state: 'out_of_date',
      facts_shown: { price: { text: '$19', against: 'differs' } },
    });
    cost = '$9';
    world.app.clock.advance(day);
    await open();
    expect(await read(opened.id)).toMatchObject({ state: 'listed', state_reason: null });
  });

  test('that is gone, or shows another product, is absent', async () => {
    const { id } = await listing({ state: 'listed' });
    world.browser.serve(own, webPage(own, 'not here', { status: 404 }));
    await run(id);
    expect(await read(id)).toMatchObject({ state: 'absent', facts_shown: {} });
    const other = await listing({ state: 'out_of_date' });
    world.browser.serve(own, '<html><body><h1>Pencil case</h1></body></html>');
    await run(other.id);
    expect(await read(other.id)).toMatchObject({ state: 'absent' });
  });

  test('that is not decided yet, or was declined, stays so with its reason', async () => {
    world.browser.serve(own, webPage(own, 'not here', { status: 404 }));
    const sent = await listing({ state: 'submitted' });
    await run(sent.id);
    expect(await read(sent.id)).toMatchObject({ state: 'submitted' });
    const declined = await listing({ state: 'rejected', state_reason: 'Only free tools' });
    await run(declined.id);
    expect(await read(declined.id)).toMatchObject({ state: 'rejected', state_reason: 'Only free tools' });
  });
});

describe('An entry without an address', () => {
  test('is looked for in the place, and its own page is read', async () => {
    const { id } = await listing({ state: 'absent', url: null });
    world.browser.serve(
      'https://directory.example/',
      '<html><body><a href="/apps/pencil">Pencil</a> <a href="/apps/pen">Pen</a></body></html>',
    );
    world.browser.serve(own, entry(costs('9')));
    await run(id);
    expect(await read(id)).toMatchObject({ state: 'listed', url: own });
  });

  test('is not called absent by the first page of a directory, and is by a list that names all', async () => {
    world.browser.serve('https://directory.example/', '<html><body><p>Many apps</p></body></html>');
    const inDirectory = await listing({ state: 'listed', url: null });
    await run(inDirectory.id);
    expect(await read(inDirectory.id)).toMatchObject({ state: 'listed' });
    const onList = await listing({ state: 'listed', url: null, kind: 'curated_list' });
    await run(onList.id);
    expect(await read(onList.id)).toMatchObject({ state: 'absent' });
  });
});

describe('A place that cannot be read', () => {
  test('keeps what was seen before, and the row says why', async () => {
    const { id } = await listing({ state: 'listed', checked_at: world.ago(day) });
    world.browser.serve('https://directory.example/robots.txt', 'User-agent: *\nDisallow: /');
    expect(await run(id)).toMatchObject([{ outcome: 'failed' }]);
    const row = await read(id);
    expect(row.state).toBe('listed');
    expect(row.state_reason).toMatch(/^directory\.example could not be read\./);
    expect(Number(row.checked_at)).toBeLessThan(Number(world.now()) - day + 60_000);
    world.browser.serve('https://directory.example/robots.txt', '');
  });

  test('is tried again where the site does not answer', async () => {
    const { id } = await listing({ state: 'listed' });
    world.browser.serve(own, webPage(own, 'fault', { status: 500 }));
    expect(await run(id)).toMatchObject([{ outcome: 'tried_again' }]);
  });
});

test('The schedule reads what is there weekly, and what is not every 28 days', async () => {
  const there = await listing({ state: 'listed' });
  const absent = await listing({ state: 'absent' });
  const nowhere = await listing({ url: null }, { url: null });
  const seen = new Map<string, number>();
  for (let n = 0; n < 28; n += 1) {
    const now = new Date(world.now().getTime() + n * day);
    const found = await world.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      venueListings(trx, { orgId: org_id, now }),
    );
    for (const { id, payload } of found) {
      expect(payload).toEqual({ venue_listing_id: id });
      seen.set(id, (seen.get(id) ?? 0) + 1);
    }
  }
  expect([seen.get(there.id), seen.get(absent.id), seen.get(nowhere.id)]).toEqual([4, 1, undefined]);
});

describe('What is read of a page', () => {
  const product: ProductToFind = {
    name: 'Pen',
    is_ambiguous: false,
    one_line: null,
    addresses: ['https://pen.example/'],
    facts: [
      { id: 'free', statement: 'Pen is free for one person.' },
      { id: 'version', statement: 'The current version is 2.1.' },
    ],
  };
  const page = (markup: string) => ({ url: own, markup, text: markup.replace(/<[^>]*>/g, ' ') });

  test('a name that is an ordinary word needs a link to the product', () => {
    const words = page('<p>Take a pen.</p>');
    expect(isShown(words, product)).toBe(true);
    expect(isShown(words, { ...product, is_ambiguous: true })).toBe(false);
    expect(isShown(page('<a href="https://www.pen.example">x</a>'), { ...product, is_ambiguous: true })).toBe(
      true,
    );
    expect(isShown(page('<p>Pencils</p>'), product)).toBe(false);
  });

  test('a price of nothing agrees with free, and what no fact speaks of is unknown', () => {
    const shown = readEntry(
      page(entry({ ...costs('0'), softwareVersion: '1.9', applicationCategory: 'Drawing' })),
      product,
    );
    expect(shown).toMatchObject({
      price: { text: 'Free', against: 'agrees', fact_id: 'free' },
      version: { text: '1.9', against: 'differs', fact_id: 'version' },
      category: { text: 'Drawing', against: 'unknown', fact_id: null },
    });
  });

  test('a list with many products on it is held to no price', () => {
    expect(readEntry(page('<p>Pen</p><p>Others cost $40</p>'), product)).toEqual({
      name: { text: 'Pen', against: 'agrees', fact_id: null },
    });
  });

  const shownOf = (markup: string, ...statements: string[]) =>
    readEntry(
      { url: own, markup, text: textOfPage(markup), is_entry: true },
      {
        ...product,
        one_line: 'Drawings that need no connection',
        facts: statements.map((statement, n) => ({ id: `fact-${n}`, statement })),
      },
    );

  test('an entry of its own is read by its words, and what nobody can tie to it is unknown', () => {
    const facts = ['Pen costs $9 a month.', 'The current version is 2.1.'];
    expect(
      shownOf('<h1>Pen</h1><p>Price: $19 a month. Version 1.0</p><p>A pencil for artists</p>', ...facts),
    ).toMatchObject({
      price: { text: '$19', against: 'differs', fact_id: 'fact-0' },
      version: { text: '1.0', against: 'differs', fact_id: 'fact-1' },
      one_line: { text: 'A pencil for artists', against: 'unknown' },
    });
    const loose = shownOf('<h1>Pen</h1><p>Others cost $40</p><p>Requires macOS version 14.0</p>', ...facts);
    expect(loose.price).toEqual({ text: '$40', against: 'unknown', fact_id: null });
    expect(loose.version).toBeUndefined();
    expect(shownOf('<h1>Pen</h1><p>Price: $5</p><p>Price: $7</p>', ...facts).price).toMatchObject({
      against: 'unknown',
    });
    const meta = '<head><meta property="og:description" content="A pencil for artists"></head><h1>Pen</h1>';
    expect(shownOf(meta).one_line).toMatchObject({ against: 'unknown' });
    expect(shownOf(`${meta}<p>A pencil for artists</p>`).one_line).toMatchObject({ against: 'differs' });
  });

  test.each([
    ['money that was raised', costs('9'), 'price', 'Pen raised $5 million in 2025.'],
    ['money that is saved', costs('9'), 'price', 'Teams save $200 a month with Pen.'],
    [
      'the system that is needed',
      { softwareVersion: '2.1' },
      'version',
      'Pen needs macOS version 14.0 or later.',
    ],
  ])('a fact of %s is no price and no version of the product', (_, said, field, statement) => {
    expect(shownOf(entry(said), statement)[field]).toMatchObject({ against: 'unknown', fact_id: null });
  });
});
