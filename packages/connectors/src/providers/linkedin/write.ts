/**
 * The writes of LinkedIn: a member's own post, and an answer to a post whose address is known.
 *
 * No application may read a member's posts or comments back without a permission that LinkedIn gives to few,
 * and LinkedIn takes no key against a second write. So when nobody knows whether one arrived, a person
 * looks: the repeat of both is `never`.
 */
import { z } from 'zod';
import { type ConnectorContext, write } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { commentAddress, commentUrn, inPath, postAddress, readTarget } from './address.ts';
import { toLittle } from './little.ts';

const api = 'https://api.linkedin.com/rest';
/** The versions come monthly, and one is served for at least a year. This one is of November 2026. */
const versionHeaders = { 'linkedin-version': '202611', 'x-restli-protocol-version': '2.0.0' };

function author(context: ConnectorContext): string {
  const id = context.connection?.external_id;
  if (id == null) {
    throw new ConnectorError('not_connected', 'LinkedIn is not connected', { provider: 'linkedin' });
  }
  return `urn:li:person:${id}`;
}

const answer = z.strictObject({ id: z.string().min(1), url: z.url() });
const textOf = (most: number, what: string) =>
  z
    .string()
    .trim()
    .min(1)
    .refine((given) => given.length <= most, {
      error: `LinkedIn takes ${most.toLocaleString('en-US')} characters in a ${what}`,
    });
/** https://www.linkedin.com/help/linkedin/answer/a528176 */
const postText = textOf(3_000, 'post');
/** LinkedIn's API names no number for a comment. This is where its own page stops, as many report. */
const commentText = textOf(1_250, 'comment');

export const send_post = write({
  args: z.strictObject({
    text: postText,
    /** A page with a preview. LinkedIn reads nothing from the page, so its title has to be given. */
    article: z
      .strictObject({ url: z.url(), title: z.string().min(1), description: z.string().min(1).nullish() })
      .nullish(),
  }),
  answer,
  capability: 'posts.write',
  repeat: 'never',
  async run(context, { text: words, article }) {
    const { headers, status } = await context.http.send({
      method: 'POST',
      url: `${api}/posts`,
      headers: versionHeaders,
      json: {
        author: author(context),
        commentary: toLittle(words),
        visibility: 'PUBLIC',
        distribution: {
          feedDistribution: 'MAIN_FEED',
          targetEntities: [],
          thirdPartyDistributionChannels: [],
        },
        ...(article == null
          ? {}
          : {
              content: {
                article: {
                  source: article.url,
                  title: article.title,
                  ...(article.description == null ? {} : { description: article.description }),
                },
              },
            }),
        lifecycleState: 'PUBLISHED',
        isReshareDisabledByAuthor: false,
      },
      answer: 'nothing',
    });
    // The body is empty: the name of the post is in a header.
    const id = headers.get('x-restli-id');
    if (id === null || !/^urn:li:(?:share|ugcPost):\d+$/.test(id)) {
      throw new ConnectorError('unexpected_answer', 'LinkedIn did not name the post: x-restli-id is gone', {
        provider: 'linkedin',
        status,
        happened: 'unknown',
      });
    }
    return { id, url: postAddress(id) };
  },
});

export const send_reply = write({
  args: z.strictObject({
    /** The address of a post or of a comment, as LinkedIn's "Copy link" gives it. */
    post_url: z.string().refine((address) => readTarget(address) !== null, {
      error: 'This is not the address of a post or a comment on LinkedIn',
    }),
    text: commentText,
  }),
  answer,
  capability: 'replies.write',
  repeat: 'never',
  async run(context, { post_url, text: words }) {
    const target = readTarget(post_url);
    if (target === null) {
      throw new ConnectorError('invalid', 'This is not the address of a post on LinkedIn', {
        provider: 'linkedin',
      });
    }
    const { body } = await context.http.send({
      method: 'POST',
      url: `${api}/socialActions/${inPath(target.comment ?? target.post)}/comments`,
      headers: versionHeaders,
      json: {
        actor: author(context),
        object: target.post,
        message: { text: words },
        ...(target.comment === null ? {} : { parentComment: target.comment }),
      },
      // The post under the name that LinkedIn itself has for it, which can be another than was asked with.
      answer: z.object({
        id: z.string().regex(/^\d+$/),
        object: z.string().regex(/^urn:li:(?:activity|share|ugcPost):\d+$/),
      }),
    });
    return { id: commentUrn(body.object, body.id), url: commentAddress(body.object, body.id) };
  },
});
