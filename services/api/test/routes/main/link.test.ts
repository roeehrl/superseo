import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import type { MainInput } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import { buildLink, buildPlacement } from '@superseo/testing/builders/draft';
import {
  buildLinkClick,
  buildMetricSnapshot,
  buildMetricSource,
} from '@superseo/testing/builders/measurement';
import { buildCampaign, buildTask } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { sourcesOf } from '../../../src/domain/metrics/catalog.ts';
import { conforms } from '../../conforms.ts';

let app: TestApp;
let pad: string;
let other: string;
let hn: string;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';

beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
  hn = (await buildVenue(app.build, { network: 'hacker_news', name: 'Hacker News' })).id;
});
afterAll(() => app.close());

const destination = 'https://pad.example/download';
const taskOf = (values: object = {}) =>
  buildTask(app.build, {
    org_id,
    product_id: pad,
    kind: 'communities.community_post',
    venue_id: hn,
    ...values,
  });
const campaignOf = async (product_id: string) => {
  const { id: audience_id } = await buildAudience(app.build, { org_id, product_id });
  return buildCampaign(app.build, { org_id, product_id, audience_id, name: 'June Launch' });
};
const refused = (input: MainInput<'link.mint'>) => app.as.member.refused('link.mint', input);

describe('link.mint', () => {
  test('makes the tagged link of a task, in lower case', async () => {
    const campaign = await campaignOf(pad);
    const task = await taskOf({ campaign_id: campaign.id });
    const link = await app.as.member.ok('link.mint', {
      task_id: task.id,
      destination: `${destination}?plan=team&utm_source=Old#get`,
    });
    expect(link).toMatchObject({
      form: 'tagged',
      product: { id: pad },
      campaign: { id: campaign.id, name: 'June Launch' },
      task: { id: task.id, title: task.title },
      placement: null,
      destination: `${destination}?plan=team#get`,
      short_host: null,
      minted: { by: { id: people.lin.membershipId } },
      retired: null,
    });
    expect(link.tag).toMatch(/^pad-[a-z2-9]{5}$/);
    expect(link.parameters).toEqual({
      utm_source: 'hackernews',
      utm_medium: 'community',
      utm_campaign: campaign.short_name ?? 'june-launch',
      utm_content: link.tag,
    });
    const url = new URL(link.url);
    expect(url.searchParams.get('plan')).toBe('team');
    expect(url.searchParams.getAll('utm_source')).toEqual(['hackernews']);
    expect(url.hash).toBe('#get');
  });

  test('a task has one link: the same again, and no second', async () => {
    const task = await taskOf();
    const first = await app.as.member.ok('link.mint', { task_id: task.id, destination });
    expect((await app.as.member.ok('link.mint', { task_id: task.id, destination })).id).toBe(first.id);
    expect((await app.as.member.ok('link.mint', { task_id: task.id })).id).toBe(first.id);
    expect(await refused({ task_id: task.id, destination: 'https://pad.example/pricing' })).toMatchObject({
      reason: 'state',
    });
  });

  test('a placement takes over the link of its task, and has a new one without it', async () => {
    const task = await taskOf();
    const first = await app.as.member.ok('link.mint', { task_id: task.id, destination });
    const placement = await buildPlacement(app.build, {
      org_id,
      product_id: pad,
      venue_id: hn,
      task_id: task.id,
    });
    expect(await app.as.member.ok('link.mint', { placement_id: placement.id })).toMatchObject({
      id: first.id,
      placement: { id: placement.id, url: placement.url, state: 'recorded', place: { id: hn } },
    });
    const alone = await buildPlacement(app.build, { org_id, product_id: pad, venue_id: hn });
    const second = await app.as.member.ok('link.mint', { placement_id: alone.id, destination });
    expect(second).toMatchObject({ placement: { id: alone.id }, task: null });
    expect(await refused({ placement_id: alone.id, task_id: task.id })).toMatchObject({ field: 'task_id' });
  });

  test('the medium follows the place, unless it is given', async () => {
    const x = await buildVenue(app.build, { network: 'x' });
    const directory = await buildVenue(app.build, { directory_kind: 'general' });
    const mint = async (values: object) =>
      (await app.as.member.ok('link.mint', { product_id: pad, destination, ...values })).parameters;
    expect(await mint({ venue_id: x.id })).toMatchObject({ utm_source: 'x', utm_medium: 'social' });
    expect(await mint({ venue_id: directory.id })).toMatchObject({ utm_medium: 'directory' });
    expect(await mint({ venue_id: x.id, medium: 'community' })).toMatchObject({ utm_medium: 'community' });
    expect(await mint({ medium: 'email' })).toMatchObject({ utm_source: 'email', utm_medium: 'email' });
    const mail = await taskOf({ kind: 'outreach.reply', venue_id: null });
    expect(await mint({ task_id: mail.id })).toMatchObject({ utm_source: 'email', utm_medium: 'email' });
  });

  test('a short link is on a subdomain of the own site, and leads to the tagged address', async () => {
    const asked = { form: 'short' as const, product_id: pad, venue_id: hn, destination };
    expect(await refused(asked)).toMatchObject({ field: 'short_host' });
    await buildProductSource(app.build, {
      org_id,
      product_id: pad,
      kind: 'site',
      url: 'https://www.pad.example/',
    });
    for (const short_host of ['go.elsewhere.example', 'pad.example'])
      expect(await refused({ ...asked, short_host })).toMatchObject({ field: 'short_host' });
    const link = await app.as.member.ok('link.mint', { ...asked, short_host: 'go.pad.example' });
    expect(link).toMatchObject({ form: 'short', short_host: 'go.pad.example' });
    expect(link.url).toBe(`https://go.pad.example/${link.tag}`);
    expect(new URL(link.destination).searchParams.get('utm_content')).toBe(link.tag);
    // The host is known from now on.
    expect(await app.as.member.ok('link.mint', asked)).toMatchObject({ short_host: 'go.pad.example' });
    expect(await refused({ ...asked, medium: 'email' })).toMatchObject({ field: 'form' });
    const strict = await buildVenue(app.build, {
      rules: json(['No shortened links.']) as never,
    });
    expect(await refused({ ...asked, venue_id: strict.id })).toMatchObject({ field: 'form' });
  });

  test('a store token is one for each channel', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id, key: 'phone' });
    const asked = { form: 'store_token' as const, product_id, store: 'app_store' as const };
    const apple = 'https://apps.apple.com/us/app/id123';
    expect(await refused({ ...asked, channel: 'reddit' })).toMatchObject({ field: 'destination' });
    expect(await refused({ ...asked, channel: 'reddit', destination: apple })).toMatchObject({
      field: 'provider_token',
    });
    const reddit = await app.as.member.ok('link.mint', {
      ...asked,
      channel: 'reddit',
      destination: apple,
      provider_token: '1234',
    });
    expect(reddit).toMatchObject({
      form: 'store_token',
      tag: 'reddit',
      channel: 'reddit',
      parameters: { pt: '1234', ct: 'reddit' },
      url: `${apple}?pt=1234&ct=reddit&mt=8`,
    });
    expect((await app.as.member.ok('link.mint', { ...asked, channel: 'reddit' })).id).toBe(reddit.id);
    // The number of the account is asked for once.
    expect(
      await app.as.member.ok('link.mint', { ...asked, channel: 'creators', destination: apple }),
    ).toMatchObject({ parameters: { pt: '1234', ct: 'creators' } });

    const play = 'https://play.google.com/store/apps/details?id=a.b';
    const google = await app.as.member.ok('link.mint', {
      ...asked,
      store: 'google_play',
      channel: 'reddit',
      destination: play,
    });
    expect(new URL(google.url).searchParams.get('referrer')).toBe('utm_source=reddit');
    const chrome = await app.as.member.ok('link.mint', {
      ...asked,
      store: 'chrome_web_store',
      channel: 'site',
      destination: 'https://chromewebstore.google.com/detail/a',
    });
    expect(chrome.url).toBe('https://chromewebstore.google.com/detail/a?utm_source=site');
  });

  test('two calls for one channel at once make one token', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const asked = {
      form: 'store_token' as const,
      product_id,
      store: 'google_play' as const,
      channel: 'reddit',
      destination: 'https://play.google.com/store/apps/details?id=c.d',
    };
    const [a, b] = await Promise.all([
      app.as.member.ok('link.mint', asked),
      app.as.admin.ok('link.mint', asked),
    ]);
    expect(a.id).toBe(b.id);
  });

  test('a store token takes the listing of the product', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    await buildProductSource(app.build, {
      org_id,
      product_id,
      kind: 'store_listing',
      store: 'google_play',
      store_item_id: 'com.example.pad',
      url: null,
    });
    const link = await app.as.member.ok('link.mint', {
      form: 'store_token',
      product_id,
      store: 'google_play',
      channel: 'site',
    });
    expect(link.destination).toContain('com.example.pad');
  });

  test('says what is missing, and what does not belong together', async () => {
    const task = await taskOf();
    for (const [input, field] of [
      [{ destination }, 'product_id'],
      [{ product_id: pad, venue_id: hn }, 'destination'],
      [{ product_id: pad, destination }, 'venue_id'],
      [{ product_id: other, task_id: task.id, destination }, 'product_id'],
      [{ product_id: pad, venue_id: hn, destination, channel: 'reddit' }, 'channel'],
      [{ product_id: pad, venue_id: hn, destination, short_host: 'go.pad.example' }, 'short_host'],
      [{ form: 'store_token', product_id: pad, channel: 'reddit' }, 'store'],
      [{ form: 'store_token', product_id: pad, store: 'app_store' }, 'channel'],
      [{ form: 'store_token', task_id: task.id, store: 'app_store', channel: 'site' }, 'form'],
    ] as const)
      expect(await refused(input), JSON.stringify(input)).toMatchObject({ reason: 'invalid', field });
    const elsewhere = await campaignOf(other);
    for (const input of [
      { task_id: missing, destination },
      { placement_id: missing, destination },
      { product_id: missing, venue_id: hn, destination },
      { product_id: pad, venue_id: missing, destination },
      { product_id: pad, venue_id: hn, campaign_id: elsewhere.id, destination },
    ])
      expect(await refused(input), JSON.stringify(input)).toMatchObject({ reason: 'not_found' });
  });

  test('an agent of the platform makes it as its run, in its product', async () => {
    const agent = app.platformAgent('supervisor', { productId: pad });
    const link = await agent.ok('link.mint', { venue_id: hn, destination });
    expect((await app.find('links', link.id))?.minted_run_id).not.toBeNull();
    const task = await taskOf({ product_id: other });
    expect(await agent.refused('link.mint', { task_id: task.id, destination })).toMatchObject({
      reason: 'scope',
    });
  });
});

describe('link.list and link.get', () => {
  test('filters, pages and shows one', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const task = await taskOf({ product_id });
    const a = await buildLink(app.build, { org_id, product_id, task_id: task.id });
    const b = await buildLink(app.build, { org_id, product_id, form: 'store_token' });
    const c = await buildLink(app.build, {
      org_id,
      product_id,
      retired_at: app.clock.now(),
      retired_by: people.dana.membershipId,
    });
    const ids = async (values: object) =>
      (await app.as.viewer.ok('link.list', { product_id, ...values })).items.map(({ id }) => id).sort();
    expect(await ids({})).toEqual([a.id, b.id, c.id].sort());
    expect(await ids({ task_id: task.id })).toEqual([a.id]);
    expect(await ids({ form: 'store_token' })).toEqual([b.id]);
    expect(await ids({ is_retired: true })).toEqual([c.id]);
    expect(await ids({ is_retired: false })).toEqual([a.id, b.id].sort());
    expect(await app.as.viewer.refused('link.list', { product_id, campaign_id: missing })).toMatchObject({
      reason: 'not_found',
    });
    const first = await app.as.viewer.ok('link.list', { product_id, limit: 2 });
    const second = await app.as.viewer.ok('link.list', {
      product_id,
      limit: 2,
      cursor: first.next_cursor ?? '',
    });
    expect([...first.items, ...second.items].map(({ id }) => id).sort()).toEqual([a.id, b.id, c.id].sort());
    expect(second.next_cursor).toBeNull();
    expect(await app.as.viewer.ok('link.get', { link_id: c.id })).toMatchObject({
      retired: { by: { id: people.dana.membershipId } },
    });
    expect(await app.as.viewer.refused('link.get', { link_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('link.stats', () => {
  const stats = async (link_id: string, values: object = {}) => {
    const { items } = await app.as.viewer.ok('link.stats', { link_id, ...values });
    expect(items).toHaveLength(1);
    return items[0];
  };
  const read = new Date('2027-01-12T03:00:00Z');
  const snapshot = (product_id: string, metric_key: string, values: object) =>
    buildMetricSnapshot(app.build, { org_id, product_id, metric_key, fetched_at: read, ...values });

  test('a short link has its clicks, without previews and bots, and the sessions behind it', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const link = await buildLink(app.build, { org_id, product_id, form: 'short' });
    const click = (day: string, clicks: number, clicks_automatic: number) =>
      buildLinkClick(app.build, { org_id, product_id, link_id: link.id, day, clicks, clicks_automatic });
    await click('2027-01-10', 9, 4);
    await click('2027-01-11', 3, 3);
    await click('2026-11-01', 100, 0);
    expect(await stats(link.id)).toMatchObject({
      link: { id: link.id },
      clicks: { value: 5, sources: ['platform'], last_day: '2027-01-10', why_none: null },
      automatic_clicks: 7,
      visits: { value: null, why_none: 'not_connected' },
      installs: null,
    });
    expect((await stats(link.id, { window: '2026-11-01_2026-11-30' }))?.clicks?.value).toBe(100);
    const quiet = await buildLink(app.build, { org_id, product_id, form: 'short' });
    expect(await stats(quiet.id)).toMatchObject({ clicks: { value: 0 }, automatic_clicks: 0 });
  });

  test('a tagged link has the sessions of analytics, and never a zero that nobody read', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const placement = await buildPlacement(app.build, { org_id, product_id, venue_id: hn });
    const link = await buildLink(app.build, { org_id, product_id, placement_id: placement.id });
    const quiet = await buildLink(app.build, { org_id, product_id });
    expect(await stats(link.id)).toMatchObject({ clicks: null, visits: { why_none: 'not_connected' } });
    const source = await buildMetricSource(app.build, { org_id, product_id, source: 'analytics' });
    expect(await stats(link.id)).toMatchObject({ visits: { value: null, why_none: 'not_read' } });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('metric_sources').set({ last_ok_at: read }).where('id', '=', source.id).execute(),
    );
    // One row names the tag, from before the post was recorded, and a later one its placement.
    await snapshot(product_id, 'placement.visits', {
      source: 'google_analytics',
      day: '2027-01-08',
      value: 2,
      dimensions: json({ tag: link.tag }),
    });
    const wrong = await snapshot(product_id, 'placement.visits', {
      source: 'google_analytics',
      day: '2027-01-09',
      value: 40,
      dimensions: json({ placement: placement.id }),
    });
    await snapshot(product_id, 'placement.visits', {
      source: 'google_analytics',
      day: '2027-01-09',
      value: 4,
      dimensions: json({ placement: placement.id }),
      supersedes: wrong.id,
    });
    expect(await stats(link.id)).toMatchObject({
      automatic_clicks: null,
      visits: {
        value: 6,
        why_none: null,
        sources: ['google_analytics'],
        last_day: '2027-01-09',
        read_at: read.toISOString(),
      },
    });
    expect(await stats(quiet.id)).toMatchObject({
      visits: { value: 0, last_day: null, read_at: read.toISOString() },
    });
  });

  test('a store token has the installs of its channel, and says what the store holds back', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const token = (store: string, channel: string) =>
      buildLink(app.build, { org_id, product_id, form: 'store_token', store, channel, tag: channel });
    const reddit = await token('app_store', 'reddit');
    const email = await token('app_store', 'email');
    const site = await token('app_store', 'site');
    const chrome = await token('chrome_web_store', 'reddit');
    expect(await stats(reddit.id)).toMatchObject({
      clicks: null,
      visits: null,
      installs: { value: null, why_none: 'not_connected', floor: 5 },
    });
    const installs = (campaign: string, day: string, values: object) =>
      snapshot(product_id, 'appstore.first_downloads', {
        source: 'app_store_connect',
        day,
        dimensions: json({ campaign }),
        ...values,
      });
    await installs('reddit', '2027-01-07', { value: 12 });
    await installs('reddit', '2027-01-08', { value: null, withheld: true });
    await installs('email', '2027-01-08', { value: null, withheld: true });
    expect((await stats(reddit.id))?.installs).toEqual({
      value: 12,
      why_none: null,
      is_least: true,
      floor: 5,
      sources: ['app_store_connect'],
      last_day: '2027-01-07',
      read_at: read.toISOString(),
    });
    expect((await stats(email.id))?.installs).toMatchObject({ value: null, why_none: 'withheld', floor: 5 });
    // Its report was read and names no such campaign: under 5, and no zero.
    for (const name of ['app_store', 'chrome_web_store'])
      for (const source of sourcesOf(name === 'app_store' ? 'appstore.first_downloads' : 'cws.installs'))
        await buildMetricSource(app.build, { org_id, product_id, source, last_ok_at: read });
    expect((await stats(site.id))?.installs).toMatchObject({ value: null, why_none: 'withheld', floor: 5 });
    expect((await stats(chrome.id))?.installs).toMatchObject({ value: 0, why_none: null, floor: null });
    await snapshot(product_id, 'cws.installs', {
      source: 'chrome_web_store',
      day: '2027-01-08',
      value: 3,
      dimensions: json({ utm_source: 'reddit' }),
    });
    expect((await stats(chrome.id))?.installs).toMatchObject({ value: 3, is_least: false });
  });

  test('filters and pages like the list, and keeps to the product of an agent', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const a = await buildLink(app.build, { org_id, product_id });
    const b = await buildLink(app.build, { org_id, product_id, form: 'short' });
    const all = await app.as.viewer.ok('link.stats', { product_id, limit: 1 });
    expect(all.window).toEqual({ from: '2026-12-15', to: '2027-01-11' });
    const next = await app.as.viewer.ok('link.stats', {
      product_id,
      limit: 1,
      cursor: all.next_cursor ?? '',
    });
    expect([...all.items, ...next.items].map(({ link }) => link.id).sort()).toEqual([a.id, b.id].sort());
    expect(next.next_cursor).toBeNull();
    expect((await app.as.viewer.ok('link.stats', { product_id, form: 'short' })).items).toMatchObject([
      { link: { id: b.id } },
    ]);
    expect(await app.as.viewer.refused('link.stats', { link_id: missing })).toMatchObject({
      reason: 'not_found',
    });
    expect(await app.as.viewer.refused('link.stats', { window: '2027-01-11_2027-01-01' })).toMatchObject({
      field: 'window',
    });
    const agent = app.platformAgent('supervisor', { productId: pad });
    expect(await agent.refused('link.stats', { link_id: a.id })).toMatchObject({ reason: 'scope' });
    expect((await agent.ok('link.stats', {})).items.every(({ link }) => link.product?.id === pad)).toBe(true);
  });
});

describe('link.retire', () => {
  test('ends a short link once, and says what the visitors lose', async () => {
    const placement = await buildPlacement(app.build, { org_id, product_id: pad, venue_id: hn });
    const link = await buildLink(app.build, {
      org_id,
      product_id: pad,
      form: 'short',
      placement_id: placement.id,
    });
    const question = await app.as.member.call('link.retire', { link_id: link.id });
    expect(question).toMatchObject({ status: 'needs_confirm' });
    for (const words of ['stops leading to', placement.url])
      expect(JSON.stringify(question)).toContain(words);
    expect((await app.find('links', link.id))?.retired_at).toBeNull();
    const retired = await app.as.member.ok('link.retire', { link_id: link.id });
    expect(retired).toMatchObject({
      retired: { by: { id: people.lin.membershipId }, at: app.clock.now().toISOString() },
    });
    app.clock.advance(60_000);
    expect(JSON.stringify(await app.as.member.call('link.retire', { link_id: link.id }))).toContain(
      'retired already',
    );
    expect((await app.as.owner.ok('link.retire', { link_id: link.id })).retired).toEqual(retired.retired);
    // The text that is out carries this link, so the post gets no other.
    expect(await refused({ placement_id: placement.id, destination })).toMatchObject({
      reason: 'state',
      next: { operation: 'link.get' },
    });
    expect(await app.as.member.refused('link.retire', { link_id: missing })).toMatchObject({
      reason: 'not_found',
    });
    expect(
      await app
        .platformAgent('supervisor', { productId: other })
        .refused('link.retire', { link_id: link.id }),
    ).toMatchObject({ reason: 'never' });
  });

  test('a task and a channel can have a new one, because nothing is out with a link of theirs yet', async () => {
    const task = await taskOf();
    const first = await app.as.member.ok('link.mint', { task_id: task.id, destination });
    expect(JSON.stringify(await app.as.member.call('link.retire', { link_id: first.id }))).toContain(
      'still opens',
    );
    await app.as.member.ok('link.retire', { link_id: first.id });
    expect((await app.as.member.ok('link.mint', { task_id: task.id, destination })).id).not.toBe(first.id);
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const asked = {
      form: 'store_token' as const,
      product_id,
      store: 'chrome_web_store' as const,
      channel: 'reddit',
      destination: 'https://chromewebstore.google.com/detail/pad',
    };
    const token = await app.as.member.ok('link.mint', asked);
    expect(JSON.stringify(await app.as.member.call('link.retire', { link_id: token.id }))).toContain(
      'its channel can have a new one',
    );
    await app.as.member.ok('link.retire', { link_id: token.id });
    expect((await app.as.member.ok('link.mint', asked)).id).not.toBe(token.id);
  });
});

conforms('main', 'link', () => app, {
  'link.mint': () => ({ product_id: pad, venue_id: hn, destination }),
  'link.list': async (app) => {
    await buildLink(app.build, { org_id, product_id: pad });
    return {};
  },
  'link.get': async (app) => ({ link_id: (await buildLink(app.build, { org_id, product_id: pad })).id }),
  'link.stats': async (app) => {
    await buildLink(app.build, { org_id, product_id: pad });
    return {};
  },
  'link.retire': async (app) => ({ link_id: (await buildLink(app.build, { org_id, product_id: pad })).id }),
});
