/** What each network is given of an approved text, held to the arguments its adapter takes. Chapter 13 section 3. */
import { ConnectorError } from '@superseo/connectors';
import { describe, expect, test } from 'vitest';
import { folded, networks, wordsOf } from '../src/approved_sends_jobs/networks.ts';
import { outgoing, payloadOf, pictureOf } from './approved_sends/outgoing.ts';

const text = 'An editor that keeps its files on your disk';
const since = new Date('2027-01-11T09:00:00Z');
const how = (name: string) => {
  const network = networks[name];
  if (network === undefined) throw new Error(`${name} is not there`);
  return network;
};
const refusal = async (work: Promise<unknown> | undefined) => {
  const error = await work?.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ConnectorError);
  expect((error as ConnectorError).kind).toBe('invalid');
  return (error as ConnectorError).message;
};

describe('Bluesky', () => {
  const ref = 'at://did:plc:abc/app.bsky.feed.post/3k';
  const url = 'https://bsky.app/profile/codonic.dev/post/3k';
  const said = { send_post: { ref, url }, send_reply: { ref, url } };

  test('gets the text, its language and its pictures with their words', async () => {
    const picture = await pictureOf('shot.png', 'image/png', Buffer.from('a picture'));
    const { out, calls } = outgoing('bluesky', said, {}, { pictures: [picture] });
    expect(await how('bluesky').post?.(out)).toEqual({ url, provider_ref: ref });
    expect(calls).toMatchObject([
      {
        method: 'send_post',
        args: {
          text,
          languages: ['en'],
          images: [
            { type: 'image/png', alt: 'shot.png', content: Buffer.from('a picture').toString('base64') },
          ],
        },
      },
    ]);
  });
  test('gets an answer with what it answers, and lists it afterwards', async () => {
    const answers_url = 'https://bsky.app/profile/somebody.example/post/3j';
    const { out, calls } = outgoing(
      'bluesky',
      {
        ...said,
        account_posts: { posts: [{ ref, url, text, posted_at: '2027-01-11T10:00:00Z' }], next_cursor: null },
      },
      { answers_url },
    );
    await how('bluesky').reply?.(out);
    expect(calls[0]).toMatchObject({ method: 'send_reply', args: { to: answers_url, text } });
    expect(await how('bluesky').shown?.(out, since)).toEqual([
      { url, provider_ref: ref, words: text, posted_at: new Date('2027-01-11T10:00:00Z') },
    ]);
  });
  test('says nothing when its list has no end', async () => {
    const page = { posts: [], next_cursor: 'more' };
    const { out, calls } = outgoing('bluesky', { account_posts: page });
    expect(await how('bluesky').shown?.(out, since)).toBeNull();
    expect(calls).toHaveLength(10);
  });
});

test('Mastodon gets the note over a text', async () => {
  const url = 'https://social.example/@codonic/11';
  const { out, calls } = outgoing(
    'mastodon',
    { send_post: { ref: '11', url }, send_reply: { ref: '11', url } },
    { fields: { content_note: 'Our own product' }, answers_url: 'https://social.example/@mia/10' },
  );
  expect(await how('mastodon').post?.(out)).toEqual({ url, provider_ref: '11' });
  await how('mastodon').reply?.(out);
  expect(calls).toMatchObject([
    { method: 'send_post', args: { text, content_note: 'Our own product', language: 'en' } },
    { method: 'send_reply', args: { to: 'https://social.example/@mia/10', text } },
  ]);
});

describe('Threads', () => {
  const url = 'https://www.threads.com/@codonic/post/abc';
  const answers_url = 'https://www.threads.com/@mia/post/xyz';

  test('finds the post that is answered by its words, and answers it by its id', async () => {
    const { out, calls } = outgoing(
      'threads',
      { find_post: { id: '77', url: answers_url }, send_reply: { id: '78', url } },
      { answers_url },
      { answered: 'Which editor keeps files local?' },
    );
    expect(await how('threads').reply?.(out)).toEqual({ url, provider_ref: '78' });
    expect(calls).toMatchObject([
      { method: 'find_post', args: { url: answers_url } },
      { method: 'send_reply', args: { post_id: '77', text } },
    ]);
  });
  test('is left to a person when nobody read the words of the post', async () => {
    const { out, calls } = outgoing('threads', {}, { answers_url });
    expect(await refusal(how('threads').reply?.(out))).toContain('by hand');
    expect(calls).toEqual([]);
  });
  test('has an address later, or the profile stands for it', async () => {
    const one = outgoing('threads', { send_post: { id: '78', url: null }, post: { id: '78', url } });
    expect(await how('threads').post?.(one.out)).toEqual({ url, provider_ref: '78' });
    const two = outgoing('threads', { send_post: { id: '78', url: null }, post: { id: '78', url: null } });
    expect(await how('threads').post?.(two.out)).toEqual({
      url: 'https://www.threads.com/@codonic',
      provider_ref: '78',
      is_shared_url: true,
    });
  });
  test('lists no answers', async () => {
    const { out } = outgoing('threads', {}, { answers_url });
    expect(await how('threads').shown?.(out, since)).toBeNull();
  });
});

test('X answers a post by the id in its address, and no other page', async () => {
  const url = 'https://x.com/codonic/status/9';
  const said = {
    send_post: { id: '9', url, cost_micros: 0 },
    send_reply: { id: '9', url, cost_micros: 0 },
  };
  const { out, calls } = outgoing('x', said, { answers_url: 'https://x.com/mia/status/8' });
  await how('x').post?.(out);
  expect(await how('x').reply?.(out)).toEqual({ url, provider_ref: '9' });
  expect(calls).toMatchObject([
    { method: 'send_post', args: { text } },
    { method: 'send_reply', args: { post_id: '8', text } },
  ]);
  const other = outgoing('x', said, { answers_url: 'https://x.com/mia' });
  expect(await refusal(how('x').reply?.(other.out))).toContain('no post on X');
});

test('LinkedIn shows the link of the text under its title', async () => {
  const url = 'https://www.linkedin.com/feed/update/urn:li:share:7';
  const { out, calls } = outgoing(
    'linkedin',
    { send_post: { id: 'urn:li:share:7', url } },
    { link: { url: 'https://codonic.dev/editor' } },
  );
  expect(await how('linkedin').post?.(out)).toEqual({ url, provider_ref: 'urn:li:share:7' });
  expect(calls[0]?.args).toMatchObject({
    text,
    article: { url: 'https://codonic.dev/editor', title: 'A plain editor' },
  });
  expect(how('linkedin').shown).toBeUndefined();
});

test('dev.to is told whether an agent wrote it', async () => {
  const url = 'https://dev.to/codonic/a-plain-editor';
  const fields = { tags: '#editor, webdev', series: 'Notes' };
  const said = { send_article: { ref: '5', url } };
  const one = outgoing('dev_to', said, { fields });
  expect(await how('dev_to').post?.(one.out)).toEqual({ url, provider_ref: '5' });
  expect(one.calls[0]?.args).toMatchObject({
    title: 'A plain editor',
    body_markdown: text,
    ai_disclosure: 'some_ai',
    tags: ['editor', 'webdev'],
    series: 'Notes',
  });
  const two = outgoing('dev_to', said, {}, { is_assisted: false });
  await how('dev_to').post?.(two.out);
  expect(two.calls[0]?.args).toMatchObject({ ai_disclosure: 'no_ai' });
  const odd = outgoing('dev_to', said, { fields: { series: 7 } });
  expect(await refusal(how('dev_to').post?.(odd.out))).toContain('series');
  expect(how('dev_to').reply).toBeUndefined();
});

describe('YouTube', () => {
  const url = 'https://www.youtube.com/watch?v=abcdefghijk';
  test('gets one video with its hash and its bytes', async () => {
    const video = await pictureOf('demo.mp4', 'video/mp4', Buffer.from('a video'));
    const { out, calls } = outgoing(
      'youtube',
      { send_video: { ref: 'abcdefghijk', url } },
      {},
      { pictures: [{ ...video, is_ai_made: true }] },
    );
    expect(await how('youtube').post?.(out)).toEqual({ url, provider_ref: 'abcdefghijk' });
    const args = calls[0]?.args as { file: { open(): AsyncIterable<Uint8Array> } };
    expect(args).toMatchObject({
      title: 'A plain editor',
      description: text,
      synthetic_media: true,
      file: { content_type: 'video/mp4', size_bytes: 7, sha256: expect.stringMatching(/^[0-9a-f]{64}$/) },
    });
    const pieces: Uint8Array[] = [];
    for await (const piece of args.file.open()) pieces.push(piece);
    expect(Buffer.concat(pieces).toString()).toBe('a video');
  });
  test('takes nothing else as a post', async () => {
    const { out } = outgoing('youtube', {});
    expect(await refusal(how('youtube').post?.(out))).toContain('one video');
  });
  test('comments under a video, and answers a comment', async () => {
    const answer = { ref: 'Ugx', url: `${url}&lc=Ugx` };
    const said = { send_comment: answer, send_reply: answer };
    const video = outgoing('youtube', said, { answers_url: url });
    await how('youtube').reply?.(video.out);
    const comment = outgoing('youtube', said, { answers_url: `${url}&lc=UgxKREhLGz1cZabcdef4AaABAg` });
    await how('youtube').reply?.(comment.out);
    expect([video, comment].map(({ calls }) => calls[0]?.method)).toEqual(['send_comment', 'send_reply']);
  });
});

test.each([
  ['threads', 'https://www.threads.com/@codonic/post/abc'],
  ['x', 'https://x.com/codonic/status/9'],
])('%s says when it was posted', async (network, url) => {
  const page = { posts: [{ id: '9', url, text, created_at: '2027-01-11T10:00:00Z' }], next_cursor: null };
  const { out } = outgoing(network, new Proxy({}, { get: () => page }) as never);
  expect(await how(network).shown?.(out, since)).toMatchObject([
    { url, provider_ref: '9', words: text, posted_at: new Date('2027-01-11T10:00:00Z') },
  ]);
});

describe('GitHub', () => {
  const venue = { id: 'v', network: 'github', community: 'codonic/editor', name: 'The editor' };
  const thread = 'https://github.com/codonic/editor/issues/4';

  test.each([
    [thread, 'reply_to_issue', 4],
    ['https://github.com/codonic/editor/pull/5#issuecomment-1', 'reply_to_issue', 5],
    ['https://github.com/codonic/editor/discussions/6', 'reply_to_discussion', 6],
  ])('answers %s with %s', async (answers_url, method, number) => {
    const url = `${answers_url.split('#')[0]}#issuecomment-9`;
    const { out, calls } = outgoing('github', { [method]: { id: '9', url } }, { venue, answers_url });
    expect(await how('github').reply?.(out)).toEqual({ url, provider_ref: '9' });
    expect(calls).toMatchObject([{ method, args: { repository: 'codonic/editor', number, body: text } }]);
  });
  test('opens an issue, or a discussion where the text names a category', async () => {
    const said = { open_issue: { number: 7, url: thread }, open_discussion: { number: 8, url: thread } };
    const one = outgoing('github', said, { venue });
    expect(await how('github').post?.(one.out)).toEqual({ url: thread, provider_ref: '7' });
    const two = outgoing('github', said, { venue, fields: { category: 'show-and-tell' } });
    expect(await how('github').post?.(two.out)).toEqual({ url: thread, provider_ref: '8' });
  });
  test('is left to a person where the address or the repository is none', async () => {
    const one = outgoing('github', {}, { venue, answers_url: 'https://github.com/codonic' });
    expect(await refusal(how('github').reply?.(one.out))).toContain('no issue');
    const two = outgoing('github', {});
    expect(await refusal(how('github').post?.(two.out))).toContain('no repository');
  });
  test('knows its own answers in a thread, and says when it did not see all of them', async () => {
    const replies = [
      { url: `${thread}#issuecomment-1`, author: 'mia', body: text, created_at: '' },
      { url: `${thread}#issuecomment-2`, author: 'Codonic', body: text, created_at: '2027-01-11T11:00:00Z' },
    ];
    const one = outgoing('github', { post: { is_whole: false, replies } }, { venue, answers_url: thread });
    expect(await how('github').shown?.(one.out, since)).toEqual([
      {
        url: `${thread}#issuecomment-2`,
        provider_ref: 'issuecomment-2',
        words: text,
        posted_at: new Date('2027-01-11T11:00:00Z'),
      },
    ]);
    const two = outgoing(
      'github',
      { post: { is_whole: false, replies: replies.slice(0, 1) } },
      { venue, answers_url: thread },
    );
    expect(await how('github').shown?.(two.out, since)).toBeNull();
  });
});

test('a text is known again without its links and its spaces, and a title where the network lists titles', () => {
  expect(folded('Look:  https://codonic.dev/a \n A plain editor!')).toBe(folded('Look: A plain editor'));
  expect(wordsOf(payloadOf('youtube'))).toBe('A plain editor');
  expect(wordsOf(payloadOf('dev_to')), 'two articles may have one title').toBe(text);
  expect(wordsOf(payloadOf('bluesky'))).toBe(text);
  expect(wordsOf(payloadOf('github', { answers_url: 'https://github.com/a/b/issues/1' }))).toBe(text);
});
