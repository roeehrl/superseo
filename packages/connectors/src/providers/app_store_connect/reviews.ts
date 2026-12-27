/** Reviews with our replies, and the ratings that the store shows. Chapter 11 sections 4.2 and 5.4. */
import { z } from 'zod';
import { type ConnectorContext, read, write } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import {
  type Api,
  apiOf,
  appId,
  bare,
  instant,
  linked,
  moment,
  ofApp,
  pick,
  provider,
  recordId,
  ref,
  resource,
  text,
  toOne,
  wrong,
} from './client.ts';

const responseSchema = resource('customerReviewResponses', {
  responseBody: z.string(),
  lastModifiedDate: moment.nullish(),
  state: z.enum(['PUBLISHED', 'PENDING_PUBLISH']),
});
type Response = z.infer<typeof responseSchema>;

const reviewSchema = linked(
  'customerReviews',
  {
    rating: z.int().min(1).max(5),
    title: text,
    body: text,
    reviewerNickname: text,
    createdDate: moment,
    territory: z.string(),
  },
  { response: toOne },
);

const replyOf = (response: Response | undefined) =>
  response === undefined
    ? null
    : {
        id: response.id,
        body: response.attributes.responseBody,
        changed_at: response.attributes.lastModifiedDate ?? null,
        /** Apple shows a reply after up to a day. */
        is_public: response.attributes.state === 'PUBLISHED',
      };

/** A review as it is now. Apple gives neither its language nor the version of the app. */
function toReview(review: z.infer<typeof reviewSchema>, responses: ReadonlyMap<string, Response>) {
  const { attributes, relationships } = review;
  return {
    id: review.id,
    stars: attributes.rating,
    title: attributes.title,
    body: attributes.body,
    author: attributes.reviewerNickname,
    written_at: attributes.createdDate,
    /** Three letters, such as `USA`. */
    territory: attributes.territory,
    reply: replyOf(responses.get(relationships.response ?? '')),
  };
}

const reviews = read({
  capability: 'reviews.read',
  args: z.strictObject({
    app_id: appId,
    /** Only those of one version, which is how a review gets its version. */
    version_id: recordId.optional(),
    /** Stops at the first review that is older. To see changes, give a moment further back. */
    since: instant.optional(),
    /** What an earlier answer gave as `next`. */
    cursor: z.string().min(1).optional(),
    most_pages: z.int().min(1).max(50).default(10),
  }),
  async run(context, { app_id, version_id, since, cursor, most_pages }) {
    const from = since === undefined ? null : new Date(since).toISOString();
    const path = version_id === undefined ? `/v1/apps/${app_id}` : `/v1/appStoreVersions/${version_id}`;
    const { items, included, next } = await apiOf(context, 'read').list(
      `${path}/customerReviews`,
      { sort: '-createdDate', include: 'response' },
      reviewSchema,
      {
        from: cursor ?? null,
        most_pages,
        enough: (page) => from !== null && page.some(({ attributes }) => attributes.createdDate < from),
      },
    );
    const responses = pick(included, 'customerReviewResponses', responseSchema);
    return {
      reviews: items
        .filter(({ attributes }) => from === null || attributes.createdDate >= from)
        .map((item) => toReview(item, responses)),
      next,
    };
  },
});

const review = read({
  capability: 'reviews.read',
  args: z.strictObject({ ...ofApp(), review_id: recordId }),
  async run(context, { review_id }) {
    const { data, included } = await apiOf(context, 'read').get(
      `/v1/customerReviews/${review_id}`,
      { include: 'response' },
      reviewSchema,
    );
    return toReview(data, pick(included, 'customerReviewResponses', responseSchema));
  },
});

const replyIs = async (api: Api, reviewId: string, body: string) => {
  const held = await api.getIfThere(`/v1/customerReviews/${reviewId}/response`, responseSchema);
  return held?.attributes.responseBody === body ? { reply_id: held.id } : null;
};

/** A review has one reply: a second text takes the place of the first. */
const replyToReview = write({
  capability: 'reviews.reply',
  // Apple's limit, from its help for replies.
  args: z.strictObject({ ...ofApp(), review_id: recordId, body: z.string().trim().min(1).max(5970) }),
  answer: z.object({ reply_id: z.string() }),
  repeat: 'find',
  find: (context, { review_id, body }) => replyIs(apiOf(context, 'write'), review_id, body),
  async run(context, { review_id, body }) {
    const { id } = await apiOf(context, 'write').send(
      'POST',
      '/v1/customerReviewResponses',
      {
        data: {
          type: 'customerReviewResponses',
          attributes: { responseBody: body },
          relationships: { review: ref('customerReviews', review_id) },
        },
      },
      responseSchema,
    );
    return { reply_id: id };
  },
});

// ----------------------------------------------------------------------------------------------- ratings

const lookupSchema = z.object({
  results: z.array(
    z.object({
      version: z.string(),
      averageUserRating: z.number().min(0).max(5),
      userRatingCount: z.int().min(0),
      averageUserRatingForCurrentVersion: z.number().min(0).max(5).nullish(),
      userRatingCountForCurrentVersion: z.int().min(0).nullish(),
    }),
  ),
});

/**
 * Apple's public listing answers about 20 calls a minute from one address, and refuses more with 403. So the
 * territories of one read are asked for one after the other, with this long between them.
 */
const mostTerritories = 20;
const lookupEvery = 3_000;

/** The API has no rating. This is a public address: it is asked without the token. */
export async function ratingIn(context: ConnectorContext, app: string, territory: string) {
  const { body } = await context.http
    .send({
      url: 'https://itunes.apple.com/lookup',
      query: { id: app, country: territory.toLowerCase() },
      answer: lookupSchema,
    })
    .catch((error: unknown) => {
      if (!(error instanceof ConnectorError) || error.kind !== 'forbidden') throw error;
      // It knows no key and no rights: a refusal is always its pace. Without the status, as our own pace is
      // told, because it says nothing about the connection and must not slow its other calls.
      throw new ConnectorError('rate_limited', 'The public listing was asked too often', {
        provider,
        retry_at: new Date(context.clock.now().getTime() + 60_000),
      });
    });
  const [shown] = body.results;
  return {
    territory,
    /** False: the app is not offered there. */
    is_listed: shown !== undefined,
    /** Null while nobody rated it: Apple writes a zero then. */
    rating: shown === undefined || shown.userRatingCount === 0 ? null : shown.averageUserRating,
    count: shown?.userRatingCount ?? null,
    version: shown?.version ?? null,
    version_rating: shown?.averageUserRatingForCurrentVersion ?? null,
    version_count: shown?.userRatingCountForCurrentVersion ?? null,
  };
}

const ratings = read({
  capability: 'ratings.read',
  args: z.strictObject({
    app_id: appId,
    /** Two letters, such as `US`. */
    territories: z
      .array(z.string().regex(/^[A-Z]{2}$/))
      .min(1)
      .max(mostTerritories),
  }),
  async run(context, { app_id, territories }) {
    const found = [];
    for (const territory of territories) {
      if (found.length > 0) {
        try {
          await context.clock.wait(lookupEvery, context.signal);
        } catch {
          throw wrong('cancelled', 'The reading of the ratings was cancelled');
        }
      }
      found.push(await ratingIn(context, app_id, territory));
    }
    return { ratings: found };
  },
});

export const reads = { reviews, review, ratings };
export const writes = { reply_to_review: replyToReview };

/** One review, for the check. */
export async function tryReviews(api: Api, app: string): Promise<void> {
  await api.list(`/v1/apps/${app}/customerReviews`, { sort: '-createdDate' }, bare('customerReviews'), {
    limit: 1,
    most_pages: 1,
  });
}
