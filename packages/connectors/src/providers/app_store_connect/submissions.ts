/**
 * Apple's review of what goes out without a build: custom pages, experiments and events. Chapter 11 section 5.
 *
 * A version of the app is no subject here. "A build is never published by the platform": the customer sends the
 * version to review, and so a submission that holds one is never sent by us either.
 */
import { z } from 'zod';
import { read, write } from '../../core/adapter.ts';
import {
  type Api,
  apiOf,
  appId,
  bare,
  isSince,
  linked,
  maybeMoment,
  platform,
  recordId,
  ref,
  resource,
  toOne,
  wrong,
} from './client.ts';

/** Our word, Apple's relationship, and the type at its other end. */
const subjects = [
  ['custom_page', 'appCustomProductPageVersion', 'appCustomProductPageVersions'],
  ['experiment', 'appStoreVersionExperimentV2', 'appStoreVersionExperiments'],
  ['event', 'appEvent', 'appEvents'],
  ['version', 'appStoreVersion', 'appStoreVersions'],
] as const;

const submissionSchema = resource('reviewSubmissions', {
  platform: z.string().nullish(),
  submittedDate: maybeMoment,
  state: z.string(),
});
type Submission = z.infer<typeof submissionSchema>;

const itemSchema = linked(
  'reviewSubmissionItems',
  { state: z.string() },
  {
    appCustomProductPageVersion: toOne,
    appStoreVersionExperimentV2: toOne,
    appEvent: toOne,
    appStoreVersion: toOne,
  },
);

async function itemsOf(api: Api, submissionId: string) {
  const { items } = await api.list(
    `/v1/reviewSubmissions/${submissionId}/items`,
    { include: subjects.map(([, relationship]) => relationship).join(',') },
    itemSchema,
  );
  return items.map(({ id, attributes, relationships }) => {
    const subject = subjects.find(([, relationship]) => relationships[relationship] !== null);
    return {
      id,
      /** `READY_FOR_REVIEW`, `ACCEPTED`, `APPROVED`, `REJECTED` or `REMOVED`. */
      state: attributes.state,
      kind: subject?.[0] ?? 'other',
      subject_id: subject === undefined ? null : relationships[subject[1]],
    };
  });
}

/** Newest first, and before them what was not sent yet. Apple names no order, so all of them are read. */
async function submissionsOf(api: Api, app: string, query: Record<string, string>): Promise<Submission[]> {
  const { items } = await api.list(
    '/v1/reviewSubmissions',
    { 'filter[app]': app, ...query },
    submissionSchema,
  );
  const at = ({ attributes }: Submission) => attributes.submittedDate ?? '9';
  return items.sort((a, b) => (at(a) < at(b) ? 1 : at(a) > at(b) ? -1 : 0));
}

const toSubmission = ({ id, attributes }: Submission) => ({
  id,
  platform: attributes.platform ?? null,
  state: attributes.state,
  submitted_at: attributes.submittedDate,
});

/** What became of a review. Apple's reasons are in the console only: the API gives the state. */
const submissions = read({
  capability: 'listing.read',
  args: z.strictObject({ app_id: appId, most: z.int().min(1).max(50).default(10) }),
  async run(context, { app_id, most }) {
    const api = apiOf(context, 'read');
    const found = [];
    for (const submission of (await submissionsOf(api, app_id, {})).slice(0, most)) {
      found.push({ ...toSubmission(submission), items: await itemsOf(api, submission.id) });
    }
    return { submissions: found };
  },
});

const submitArgs = z.strictObject({
  app_id: appId,
  platform: platform.default('IOS'),
  items: z
    .array(z.strictObject({ kind: z.enum(['custom_page', 'experiment', 'event']), id: recordId }))
    .min(1)
    .max(50),
});

const submitForReview = write({
  capability: 'listing.write',
  args: submitArgs,
  answer: z.object({ submission_id: z.string() }),
  repeat: 'find',
  /**
   * Only what was sent since the write began is ours. It is ours also when Apple rejected it or a person took
   * it back in the meantime: to send it once more is for a person to say.
   */
  async find(context, { app_id, platform: on, items }, { since }) {
    const api = apiOf(context, 'write');
    const states = 'WAITING_FOR_REVIEW,IN_REVIEW,UNRESOLVED_ISSUES,CANCELING,COMPLETING,COMPLETE';
    const sent = await submissionsOf(api, app_id, { 'filter[platform]': on, 'filter[state]': states });
    for (const { id, attributes } of sent) {
      if (!isSince(attributes.submittedDate, since)) break;
      const held = await itemsOf(api, id);
      const isOurs = items.every((item) =>
        held.some(({ kind, subject_id }) => kind === item.kind && subject_id === item.id),
      );
      if (isOurs) return { submission_id: id };
    }
    return null;
  },
  async run(context, { app_id, platform: on, items }) {
    const api = apiOf(context, 'write');
    const drafts = { 'filter[platform]': on, 'filter[state]': 'READY_FOR_REVIEW' };
    const [draft] = await submissionsOf(api, app_id, drafts);
    const held =
      draft === undefined ? [] : (await itemsOf(api, draft.id)).filter((i) => i.state !== 'REMOVED');
    const isAsked = ({ kind, subject_id }: { kind: string; subject_id: string | null }) =>
      items.some((item) => item.kind === kind && item.id === subject_id);
    if (!held.every(isAsked)) {
      throw wrong(
        'invalid',
        'App Store Connect has a submission in preparation with something else in it. A person sends it or empties it first',
      );
    }
    const { id: submissionId } =
      draft ??
      (await api.send(
        'POST',
        '/v1/reviewSubmissions',
        {
          data: {
            type: 'reviewSubmissions',
            attributes: { platform: on },
            relationships: { app: ref('apps', app_id) },
          },
        },
        bare('reviewSubmissions'),
      ));
    for (const { kind, id } of items) {
      if (held.some((item) => item.kind === kind && item.subject_id === id)) continue;
      const [, relationship, type] = subjects.find(([name]) => name === kind) ?? subjects[0];
      await api.send(
        'POST',
        '/v1/reviewSubmissionItems',
        {
          data: {
            type: 'reviewSubmissionItems',
            relationships: {
              reviewSubmission: ref('reviewSubmissions', submissionId),
              [relationship]: ref(type, id),
            },
          },
        },
        bare('reviewSubmissionItems'),
      );
    }
    await api.send(
      'PATCH',
      `/v1/reviewSubmissions/${submissionId}`,
      { data: { type: 'reviewSubmissions', id: submissionId, attributes: { submitted: true } } },
      bare('reviewSubmissions'),
    );
    return { submission_id: submissionId };
  },
});

export const reads = { submissions };
export const writes = { submit_for_review: submitForReview };
