/**
 * What is written to YouTube: a video on the organization's own channel, a comment and a reply. Chapter 04
 * section 4, chapter 08 (`ext.video`), chapter 13 sections 5.4 and 5.10.
 *
 * YouTube takes no key against a second write. What may have arrived is looked for among the newest of its
 * place: a video by its title in the list of the channel's uploads, a comment by its text and its author.
 */
import { z } from 'zod';
import { type ConnectorContext, write } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { aboutComment, api, channelId, problem, provider, scope } from './client.ts';
import {
  commentRef,
  commentSchema,
  commentUrl,
  named,
  type RawComment,
  threadSchema,
  topOf,
  videoRef,
  videoUrl,
} from './posts.ts';
import { answersTo, readThreads, readUploads, videosOf } from './reads.ts';
import { uploadVideo, type VideoFile } from './upload.ts';

const answer = z.strictObject({ ref: z.string(), url: z.url() });

/** The clocks of the two may differ by a minute. */
const slack = 60_000;
const folded = (text: string) => text.normalize('NFC').replace(/\s+/gu, ' ').trim();

// ---------------------------------------------------------------------------------------------------- video

/** YouTube refuses these two signs in the title and in the description. */
const plain = z.string().refine((given) => !/[<>]/.test(given), 'YouTube takes no < and no >');
/** Tags with a space count two more, and so does what stands between two of them. */
const lengthOf = (tags: readonly string[]) =>
  tags.reduce((all, tag) => all + tag.length + (tag.includes(' ') ? 2 : 0), Math.max(0, tags.length - 1));

const file = z.strictObject({
  content_type: z.string().regex(/^(?:video\/[\w.+-]+|application\/octet-stream)$/),
  size_bytes: z
    .int()
    .positive()
    .max(256 * 1024 ** 3),
  /** What says which file it is, such as its sha256: the same key with another file is refused by it. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  /** Gives the bytes from the beginning, such as the body of a file of the store. Nothing is read before. */
  open: z.custom<VideoFile['open']>((given) => typeof given === 'function', 'The file cannot be opened'),
});

const send_video = write({
  capability: 'posts.write',
  args: z.strictObject({
    title: plain.trim().min(1).max(100),
    description: plain.max(5000).default(''),
    tags: z
      .array(plain.trim().min(1))
      .refine((given) => lengthOf(given) <= 500, 'YouTube takes tags of 500 characters together')
      .optional(),
    /** YouTube's number of a category, such as `28` for science and technology. */
    category: z.string().regex(/^\d+$/).optional(),
    /** Of the title and the description. */
    language: z.string().min(2).optional(),
    visibility: z.enum(['public', 'unlisted', 'private']).default('public'),
    made_for_kids: z.boolean().default(false),
    /** True: it shows people, places or events that look real and are made or changed. YouTube says so. */
    synthetic_media: z.boolean().optional(),
    notify_subscribers: z.boolean().default(true),
    file,
  }),
  answer,
  repeat: 'find',
  async find(context, { title }, { since }) {
    const from = new Date(since.getTime() - slack).toISOString();
    const { items } = await readUploads(context, { from: null, most_pages: 4, since: from });
    const ours = items.find(
      ({ snippet }) =>
        Date.parse(snippet.publishedAt) >= Date.parse(from) && folded(snippet.title) === folded(title),
    );
    if (ours === undefined) return null;
    const { videoId } = ours.contentDetails;
    return { ref: videoId, url: videoUrl(videoId) };
  },
  async run(context, given, { key }) {
    // YouTube would take it with the permission for comments. The person said no to this one.
    if (context.connection?.scopes.includes(scope.upload) !== true) {
      throw problem('forbidden', 'The permission to upload was not given on the consent page');
    }
    const { title, description, tags, category, language, visibility } = given;
    const { id } = await uploadVideo(context, given.file, {
      name: `${key} ${given.file.sha256}`,
      parts: 'snippet,status',
      notify_subscribers: given.notify_subscribers,
      video: {
        snippet: {
          title,
          description,
          ...(tags === undefined ? {} : { tags }),
          ...(category === undefined ? {} : { categoryId: category }),
          ...(language === undefined ? {} : { defaultLanguage: language }),
        },
        status: {
          privacyStatus: visibility,
          selfDeclaredMadeForKids: given.made_for_kids,
          ...(given.synthetic_media === undefined ? {} : { containsSyntheticMedia: given.synthetic_media }),
        },
      },
    });
    return { ref: id, url: videoUrl(id) };
  },
});

// ------------------------------------------------------------------------------------------------- comments

const text = z.string().trim().min(1).max(10_000);

const isOurs = (context: ConnectorContext, wanted: string, since: Date) => {
  const own = channelId(context);
  return ({ snippet }: RawComment) =>
    snippet.authorChannelId?.value === own &&
    Date.parse(snippet.publishedAt) >= since.getTime() - slack &&
    folded(snippet.textOriginal ?? snippet.textDisplay) === folded(wanted);
};

const videoOf = (ref: string): string => {
  const { video } = named(ref);
  if (video === null) throw new Error('The reference was not checked');
  return video;
};
const commentOf = (ref: string): string => {
  const { comment } = named(ref);
  if (comment === null) throw new Error('The reference was not checked');
  return topOf(comment);
};

const send_comment = write({
  capability: 'replies.write',
  args: z.strictObject({ /** The video. */ to: videoRef, text }),
  answer,
  repeat: 'find',
  /**
   * A channel may hold new comments until its owner has read them, and YouTube shows those to the owner
   * alone. So under a video of somebody else, a comment that is not listed may be there all the same, and a
   * person decides.
   */
  async find(context, { to, text: wanted }, { since }) {
    const video = videoOf(to);
    const ours = isOurs(context, wanted, since);
    const look = async (held: boolean) => {
      const { items, next } = await readThreads(context, {
        of: { videoId: video },
        from: null,
        most_pages: 20,
        begun_since: new Date(since.getTime() - slack).toISOString(),
        held,
      });
      const found = items.find(({ snippet }) => ours(snippet.topLevelComment));
      return { found, is_whole: next === null };
    };
    const shown = await look(false);
    const answerOf = ({ id }: { id: string }) => ({ ref: id, url: commentUrl(video, id) });
    if (shown.found !== undefined) return answerOf(shown.found);
    const [under] = await videosOf(context, [video]);
    if (shown.is_whole && under?.snippet.channelId === channelId(context)) {
      const held = await look(true);
      if (held.found !== undefined) return answerOf(held.found);
      if (held.is_whole) return null;
    }
    throw new ConnectorError(
      'unknown_outcome',
      'YouTube does not list the comment, and it may be waiting for the owner of the video. Look there first',
      { provider, happened: 'unknown' },
    );
  },
  async run(context, { to, text: textOriginal }) {
    const videoId = videoOf(to);
    const { body } = await aboutComment('invalid', () =>
      context.http.send({
        method: 'POST',
        url: `${api}/commentThreads`,
        query: { part: 'snippet' },
        json: { snippet: { videoId, topLevelComment: { snippet: { textOriginal } } } },
        answer: z.object({ id: z.string().min(1) }),
      }),
    );
    return { ref: body.id, url: commentUrl(videoId, body.id) };
  },
});

/** The thread says which video it is under, and whether the channel may answer in it. */
async function threadOf(context: ConnectorContext, top: string) {
  const { body } = await aboutComment('not_found', () =>
    context.http.send({
      url: `${api}/commentThreads`,
      query: { part: 'snippet', id: top, textFormat: 'plainText' },
      answer: z.object({ items: z.array(threadSchema) }),
    }),
  );
  const [found] = body.items;
  if (found === undefined) throw problem('not_found', 'The comment to answer is not there any more');
  const { videoId } = found.snippet;
  if (videoId === undefined) throw problem('invalid', 'The comment to answer is not under a video');
  return { video: videoId, can_reply: found.snippet.canReply };
}

const send_reply = write({
  capability: 'replies.write',
  /** To a comment. YouTube has one level of answers: one to an answer is put into the same thread. */
  args: z.strictObject({ to: commentRef, text }),
  answer,
  repeat: 'find',
  /** Here YouTube lists a comment that is held as well, to the one who wrote it. */
  async find(context, { to, text: wanted }, { since }) {
    const top = commentOf(to);
    const found = (await answersTo(context, top)).find(isOurs(context, wanted, since));
    if (found === undefined) return null;
    const { video } = await threadOf(context, top);
    return { ref: found.id, url: commentUrl(video, found.id) };
  },
  async run(context, { to, text: textOriginal }) {
    const top = commentOf(to);
    const { video, can_reply } = await threadOf(context, top);
    if (!can_reply) throw problem('invalid', 'YouTube takes no answer of this channel to this comment');
    const { body } = await aboutComment('invalid', () =>
      context.http.send({
        method: 'POST',
        url: `${api}/comments`,
        query: { part: 'snippet' },
        json: { snippet: { parentId: top, textOriginal } },
        answer: commentSchema.pick({ id: true }),
      }),
    );
    return { ref: body.id, url: commentUrl(video, body.id) };
  },
});

export const writes = { send_video, send_comment, send_reply };
