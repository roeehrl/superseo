/** The same jobs over networks that say who sees a post, that warn, and that tell the replies apart by an address. */
import { buildAccount, buildOpportunity } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import * as bluesky from '../../../packages/connectors/test/bluesky.recordings.ts';
import * as mastodon from '../../../packages/connectors/test/mastodon.recordings.ts';
import { distanceFrom, linkIsIn, plainText } from '../src/placements_jobs/text.ts';
import { answerWith, createWorld, hour, minute, org_id, type World } from './placements/world.ts';

let world: World;
interface Place {
  readonly venue_id: string;
  readonly account_id: string;
}
let onBluesky: Place;
let onMastodon: Place;
beforeAll(async () => {
  world = await createWorld();
  const add = async (
    network: 'bluesky' | 'mastodon',
    handle: string,
    credential: Parameters<World['connect']>[0]['credential'],
    values: object,
  ): Promise<Place> => {
    const venue = await world.venue(network, { name: network });
    const connection_id = await world.connect({ provider: network, credential, values });
    const account = await buildAccount(world.app.build, {
      org_id,
      venue_id: venue.id,
      handle,
      connection_id,
    });
    return { venue_id: venue.id, account_id: account.id };
  };
  const { mina } = bluesky;
  onBluesky = await add('bluesky', `@${mina.handle}`, bluesky.credential, {
    external_id: mina.did,
    external_name: `@${mina.handle}`,
  });
  onMastodon = await add('mastodon', '@mina@social.example', mastodon.credential, {
    host: mastodon.host,
    external_id: mastodon.mina.id,
    external_name: `@mina@${mastodon.host}`,
    scopes: ['read', 'write:statuses'],
  });
});
afterAll(() => world.close());
beforeEach(() => world.reset());

const { mina, omar } = bluesky;
const key = '3mcbbbbbbbb2b';
const said = 'We measure it by hand';
const publicPosts = 'public.api.bsky.app/xrpc/app.bsky.feed.getPosts';
const post = (values: object = {}) =>
  world.post(
    {
      ...onBluesky,
      route: 'api',
      url: `https://bsky.app/profile/${mina.handle}/post/${key}`,
      provider_ref: bluesky.uri(mina, key),
      posted_at: world.ago(hour),
      replies_until: new Date(world.now().getTime() + 24 * hour),
      ...values,
    },
    said,
  );
const own = () => bluesky.view(mina, key, { text: said, at: world.ago(hour).toISOString() });
const thread = (...replies: object[]) =>
  world.put('bsky.social/xrpc/app.bsky.feed.getPostThread', {
    thread: {
      $type: 'app.bsky.feed.defs#threadViewPost',
      post: own(),
      replies: replies.map((one) => ({
        $type: 'app.bsky.feed.defs#threadViewPost',
        post: one,
        replies: [],
      })),
    },
  });
const answer = (id: string, text: string) =>
  bluesky.view(omar, id, {
    text,
    at: world.ago(minute).toISOString(),
    record: { reply: { root: bluesky.ref(mina, key), parent: bluesky.ref(mina, key) } },
  });

describe('Bluesky', () => {
  test('shows a post to everybody, with its numbers', async () => {
    const { id } = await post();
    world.put(publicPosts, { posts: [own()] });
    expect(await world.run('placement.check_live', { placement_id: id })).toMatchObject([
      { outcome: 'done' },
    ]);
    expect(await world.find('placements', id)).toMatchObject({
      state: 'live',
      verified_by: 'api',
      live_text: said,
      differs_from_approved: false,
    });
    expect(await world.numbers('placement.reactions', id)).toMatchObject([
      { kind: 'comments', value: 2 },
      { kind: 'likes', value: 9 },
      { kind: 'quotes', value: 0 },
      { kind: 'reposts', value: 1 },
    ]);
  });

  test('turns a conversation that listening found into the reply that it is', async () => {
    const { id } = await post();
    const found = await buildOpportunity(world.app.build, {
      org_id,
      product_id: world.pad.id,
      venue_id: onBluesky.venue_id,
      conversation_key: `bluesky:${omar.handle}/3mccccccccc2c`,
    });
    thread(answer('3mccccccccc2c', 'How long does that take?'));
    world.app.fakes.providers.anthropic.script('sorter.classify', {
      output: { kind: 'question', confidence: 0.9, is_hostile: false, warns_account: false },
    });
    await world.run('placement.read_replies', { placement_id: id });
    const rows = await world.query(sql`select * from opportunities where org_id = ${org_id}`);
    expect(rows).toMatchObject([
      { id: found.id, origin: 'reply', placement_id: id, reply_kind: 'question', state: 'queued' },
    ]);
  });
});

describe('Mastodon', () => {
  test('warns an account: its tasks wait, a person is asked, and one warning counts once', async () => {
    const at = `${mastodon.host}/api/v1`;
    const warned = world.ago(hour).toISOString();
    world.put(`${at}/accounts/verify_credentials`, mastodon.mina);
    world.put(`${at}/accounts/101/statuses`, [
      mastodon.status(mastodon.mina, '910', { at: warned, content: '<p>Pad is out</p>' }),
    ]);
    world.put(`${at}/notifications`, (url: URL) =>
      answerWith(
        url.searchParams.has('max_id')
          ? []
          : [
              {
                id: '60',
                type: 'moderation_warning',
                created_at: warned,
                group_key: 'ungrouped-60',
                account: mastodon.mina,
                moderation_warning: {
                  id: '7',
                  action: 'delete_statuses',
                  text: 'This is advertising',
                  status_ids: ['910'],
                  target_account: mastodon.mina,
                  appeal: null,
                  created_at: warned,
                },
              },
            ],
      ),
    );
    const waits = await world.task({ venue_id: onMastodon.venue_id, account_id: onMastodon.account_id });
    const { account_id } = onMastodon;
    expect(await world.run('collect.account_activity', { account_id })).toMatchObject([{ outcome: 'done' }]);
    const account = await world.find('accounts', account_id);
    expect(account).toMatchObject({
      standing: 'limited',
      standing_reason: 'The network sent the account a warning.',
      promotional_share: '1.000',
      recent_activity: { posts: 1, promotional: 1, warned_at: warned },
    });
    // What the moderators wrote is text from outside, and is in no sentence of ours.
    expect(JSON.stringify(account)).not.toContain('advertising');
    expect(await world.find('tasks', waits.id)).toMatchObject({ state: 'held' });
    await world.run('collect.account_activity', { account_id });
    expect(await world.tasksAbout('account', account_id)).toHaveLength(1);
    expect((await world.find('accounts', account_id)).recent_activity).toMatchObject({ warned_at: warned });
  });
});

describe('a text of ours', () => {
  test('has the distance of chapter 23 to a suggestion', () => {
    expect(distanceFrom('one two three four', 'one two three four')).toBe(0);
    expect(distanceFrom('one two three four', 'one three')).toBe(0.5);
    expect(distanceFrom('mine', 'yours')).toBe(1);
    expect(distanceFrom('', 'yours')).toBe(1);
  });

  test('is known where the network set it in its own way, and with it its link', () => {
    expect(plainText('Pad **works** offline: https://pad.example/a?b=1')).toBe(
      plainText('Pad works offline: pad.example/a?…'),
    );
    expect(plainText('Pad is at https://pad.example/')).toBe(plainText('Pad is at pad.example'));
    expect(plainText('Pad works offline')).not.toBe(plainText('Pad works online'));
    const link = { url: 'https://pad.example/?ref=pad-ab12c', tag: 'pad-ab12c' };
    expect(linkIsIn(link, ['see pad.example/?ref=pad-ab12c'])).toBe(true);
    expect(linkIsIn(link, ['https://out.example/?to=https%3A%2F%2Fpad.example%2F%3Fref%3Dpad-ab12c'])).toBe(
      true,
    );
    expect(linkIsIn(link, ['https://pad.example/'])).toBe(false);
  });
});
