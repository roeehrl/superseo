/**
 * The reviews of the last week that have a text, and the one reply that each may have. Chapter 11 sections
 * 4.2, 4.3 and 5.4. Older reviews are in the monthly file (./reports.ts).
 *
 * An app may be asked 200 times an hour and answer 2,000 reviews a day. Google counts this for each app, so a
 * quota that is spent stops the reviews of that app and nothing else of the connection.
 *
 * https://developers.google.com/android-publisher/reply-to-reviews
 */
import { z } from 'zod';
import type { ConnectorContext } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { cursor } from '../../core/fields.ts';
import { readPages } from '../../core/pages.ts';
import { nextPacificMidnight } from '../google/errors.ts';
import { applications, packageName, provider, readSignedIn, writeSignedIn } from './account.ts';

const pageSize = 100;
const replyWindowMs = 7 * 86_400_000;

const timeSchema = z
  .object({ seconds: z.coerce.number(), nanos: z.number().default(0) })
  .transform(({ seconds, nanos }) => new Date(seconds * 1000 + Math.floor(nanos / 1e6)));

const reviewSchema = z.object({
  reviewId: z.string().min(1),
  authorName: z.string().optional(),
  comments: z
    .array(
      z.object({
        userComment: z
          .object({
            text: z.string().default(''),
            lastModified: timeSchema,
            starRating: z.int().min(1).max(5),
            reviewerLanguage: z.string().optional(),
            device: z.string().optional(),
            androidOsVersion: z.int().optional(),
            appVersionCode: z.int().optional(),
            appVersionName: z.string().optional(),
            thumbsUpCount: z.int().optional(),
            thumbsDownCount: z.int().optional(),
            deviceMetadata: z.object({ deviceClass: z.string().optional() }).optional(),
          })
          .optional(),
        developerComment: z.object({ text: z.string().default(''), lastModified: timeSchema }).optional(),
      }),
    )
    .refine((comments) => comments.some(({ userComment }) => userComment !== undefined)),
});
type GivenReview = z.infer<typeof reviewSchema>;

const pageSchema = z
  .object({
    reviews: z.array(reviewSchema).default([]),
    tokenPagination: z.object({ nextPageToken: z.string().optional() }).optional(),
  })
  .default({ reviews: [] });

function show({ reviewId, authorName, comments }: GivenReview) {
  const [comment] = comments.flatMap(({ userComment }) => (userComment === undefined ? [] : [userComment]));
  const reply = comments.find(({ developerComment }) => developerComment !== undefined)?.developerComment;
  if (comment === undefined) throw new Error('The schema lets no review through that nobody wrote');
  const { text, lastModified } = comment;
  // Where a review has a title, a tab stands between it and the text.
  const tab = text.indexOf('\t');
  return {
    review_id: reviewId,
    author: authorName || null,
    stars: comment.starRating,
    title: tab < 0 ? null : text.slice(0, tab).trim() || null,
    text: text.slice(tab + 1).trim(),
    language: comment.reviewerLanguage ?? null,
    app_version: comment.appVersionName ?? null,
    app_version_code: comment.appVersionCode ?? null,
    android_api_level: comment.androidOsVersion ?? null,
    device: comment.device ?? null,
    device_class: comment.deviceMetadata?.deviceClass ?? null,
    thumbs_up: comment.thumbsUpCount ?? 0,
    thumbs_down: comment.thumbsDownCount ?? 0,
    /** When it was written, or changed last: the API does not tell the two apart. */
    modified_at: lastModified.toISOString(),
    /** Until then the API takes a reply. */
    reply_until: new Date(lastModified.getTime() + replyWindowMs).toISOString(),
    reply: reply === undefined ? null : { text: reply.text, replied_at: reply.lastModified.toISOString() },
  };
}
export type Review = ReturnType<typeof show>;

/** The code of the error when the quota of one app is spent. */
export const reviewQuota = 'review_quota';

/**
 * Calls Google about the reviews of one app. The host pauses the whole connection for a quota that the
 * provider says is spent, which is told by the status of its answer. So this error comes without one: the
 * other apps, the reports and the listing go on, and the caller still learns from when to try again.
 */
export async function aboutReviews<Result>(
  { clock }: ConnectorContext,
  app: string,
  what: 'read' | 'reply',
  work: () => Promise<Result>,
): Promise<Result> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof ConnectorError)) throw error;
    const now = clock.now();
    // The quota of all calls is one of a minute, and never asks for a longer pause.
    const isLong = error.retry_at !== null && error.retry_at.getTime() - now.getTime() > 60_000;
    if (error.kind !== 'quota_spent' && !(error.kind === 'rate_limited' && isLong)) throw error;
    const again = what === 'read' ? new Date(now.getTime() + 3_600_000) : nextPacificMidnight(now);
    const spent = what === 'read' ? 'read 200 times an hour' : 'answered 2,000 times a day';
    throw new ConnectorError('rate_limited', `The reviews of ${app} may be ${spent}, and that is used up`, {
      provider,
      code: reviewQuota,
      retry_at: error.retry_at ?? again,
    });
  }
}

const reviewUrl = (app: string, id: string) => `${applications}/${app}/reviews/${encodeURIComponent(id)}`;

async function readOne(context: ConnectorContext, app: string, id: string): Promise<Review> {
  const { body } = await aboutReviews(context, app, 'read', () =>
    context.http.send({ url: reviewUrl(app, id), answer: reviewSchema }),
  );
  return show(body);
}

export const reviews = readSignedIn({
  args: z.strictObject({
    package_name: packageName,
    cursor,
  }),
  capability: 'reviews.read',
  async run(context, { package_name, cursor }) {
    const { items, next } = await readPages<GivenReview, string>({
      provider: 'google_play',
      from: cursor,
      // A tenth of what the hour allows.
      most_pages: 20,
      async page(token) {
        const { body } = await aboutReviews(context, package_name, 'read', () =>
          context.http.send({
            url: `${applications}/${package_name}/reviews`,
            query: { maxResults: pageSize, token },
            answer: pageSchema,
          }),
        );
        return { items: body.reviews, next: body.tokenPagination?.nextPageToken || null };
      },
    });
    return { reviews: items.map(show), next_cursor: next };
  },
});

export const review = readSignedIn({
  args: z.strictObject({ package_name: packageName, review_id: z.string().min(1) }),
  capability: 'reviews.read',
  run: (context, { package_name, review_id }) => readOne(context, package_name, review_id),
});

/** Google takes tags out of a reply. */
const asKept = (text: string) =>
  text
    .replace(/<[^<>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const replyText = z
  .string()
  .trim()
  .min(1)
  .refine((text) => [...text].length <= 350, 'A reply has at most 350 characters');

/**
 * Sets the one reply of a review. The person is told of the first one after they wrote or changed it. A reply
 * that somebody wrote in Play Console in the meantime is never replaced unasked: `replaces` names it.
 */
export const reply_to_review = writeSignedIn({
  args: z.strictObject({
    package_name: packageName,
    review_id: z.string().min(1),
    text: replyText,
    /** The text of the reply that is there now, for a change of it. */
    replaces: z.string().optional(),
  }),
  answer: z.strictObject({ review_id: z.string(), text: z.string(), replied_at: z.iso.datetime() }),
  capability: 'reviews.reply',
  repeat: 'safe',
  async run(context, { package_name, review_id, text, replaces }) {
    const { reply } = await readOne(context, package_name, review_id);
    if (reply !== null && asKept(reply.text) === asKept(text)) return { review_id, ...reply };
    if (reply !== null && (replaces === undefined || asKept(replaces) !== asKept(reply.text))) {
      throw new ConnectorError('invalid', 'This review has another reply already', {
        provider,
        code: 'already_replied',
      });
    }
    const { body } = await aboutReviews(context, package_name, 'reply', () =>
      context.http.send({
        method: 'POST',
        url: `${reviewUrl(package_name, review_id)}:reply`,
        json: { replyText: text },
        // The same text again changes nothing, and nobody is told twice.
        repeat: 'safe',
        answer: z.object({ result: z.object({ replyText: z.string(), lastEdited: timeSchema }) }),
      }),
    );
    const { result } = body;
    return { review_id, text: result.replyText, replied_at: result.lastEdited.toISOString() };
  },
});
