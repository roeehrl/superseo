/**
 * What stands around a text that a person reads: whom an email is written to, and the review or the post that a reply
 * answers. The words of others go beside the data, as text from outside. Chapter 18a sections 8.9 and 8.11.
 */
import type { Wire } from '@superseo/api-contract/ops';
import type { answeredSchema, writtenToSchema } from '@superseo/api-contract/ops/main/standing';
import type { z } from 'zod';
import type { OutsideText, ReadContext } from '../../context.ts';
import { storeName } from '../stores/names.ts';
import { idsIn } from './names.ts';

export type Answered = Wire<z.output<typeof answeredSchema>>;
type WrittenTo = Wire<z.output<typeof writtenToSchema>>;

export interface AboutText {
  readonly to: WrittenTo | null;
  readonly subject: string | null;
  readonly answers: Answered | null;
}

const nothing: AboutText = { to: null, subject: null, answers: null };
const wordsOf = (title: string | null, body: string): string =>
  [title ?? '', body].filter((part) => part.trim() !== '').join('\n');

async function readDrafts(ctx: ReadContext, versionIds: readonly string[]) {
  return ctx.trx
    .selectFrom('draft_versions as version')
    .innerJoin('drafts as draft', (join) =>
      join.onRef('draft.id', '=', 'version.draft_id').onRef('draft.org_id', '=', 'version.org_id'),
    )
    .leftJoin('mail_threads as thread', (join) =>
      join.onRef('thread.id', '=', 'draft.mail_thread_id').onRef('thread.org_id', '=', 'draft.org_id'),
    )
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom('store_reviews as held')
          .leftJoin('tasks as task', (join) =>
            join.onRef('task.org_id', '=', 'draft.org_id').onRef('task.id', '=', 'draft.task_id'),
          )
          .selectAll('held')
          .whereRef('held.org_id', '=', 'draft.org_id')
          .where((or) =>
            or.or([
              or('held.draft_id', '=', or.ref('draft.id')),
              or.and([
                or('task.record_kind', '=', 'store_review'),
                or('held.id', '=', or.ref('task.record_id')),
              ]),
            ]),
          )
          .orderBy('held.draft_id', (order) => order.nullsLast())
          .orderBy('held.id')
          .limit(1)
          .as('review'),
      (join) => join.onTrue(),
    )
    .select([
      'version.id',
      'draft.title',
      'draft.answers_url',
      'draft.product_id',
      'draft.mail_thread_id',
      (eb) => eb.fn.coalesce('draft.lead_person_id', 'thread.lead_person_id').as('lead_person_id'),
      'review.id as review_id',
      'review.store',
      'review.stars',
      'review.title as review_title',
      'review.body as review_body',
      'review.app_version',
      'review.last_seen_at',
    ])
    .where('version.org_id', '=', ctx.orgId)
    .where('version.id', 'in', [...versionIds])
    .execute();
}
type Row = Awaited<ReturnType<typeof readDrafts>>[number];

async function readPeople(ctx: ReadContext, ids: readonly string[]): Promise<ReadonlyMap<string, WrittenTo>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.trx
    .selectFrom('lead_people as person')
    .innerJoin('leads as lead', (join) =>
      join.onRef('lead.id', '=', 'person.lead_id').onRef('lead.org_id', '=', 'person.org_id'),
    )
    .select(['person.id', 'person.name', 'person.email', 'lead.id as lead_id', 'lead.name as lead_name'])
    .where('person.org_id', '=', ctx.orgId)
    .where('person.id', 'in', [...ids])
    .execute();
  return new Map(
    rows.map(({ id, name, email, lead_id, lead_name }) => [
      id,
      { lead_person_id: id, name, address: email, lead: { id: lead_id, name: lead_name } },
    ]),
  );
}

async function readPosts(ctx: ReadContext, urls: readonly string[]) {
  if (urls.length === 0) return [];
  return ctx.trx
    .selectFrom('opportunities')
    .select(['id', 'product_id', 'url', 'title', 'extract', 'author_handle', 'seen_at'])
    .where('org_id', '=', ctx.orgId)
    .where('url', 'in', [...urls])
    .orderBy('seen_at', 'desc')
    .orderBy('id')
    .execute();
}

/** By the id of the version. What a text answers is told once, whatever number of texts answer it. */
export async function aboutTexts(
  ctx: ReadContext,
  versionIds: readonly (string | null)[],
): Promise<(versionId: string | null) => AboutText> {
  const ids = idsIn(versionIds);
  if (ids.length === 0) return () => nothing;
  const rows = await readDrafts(ctx, ids);
  const people = await readPeople(ctx, idsIn(rows.map(({ lead_person_id }) => lead_person_id)));
  const posts = await readPosts(ctx, idsIn(rows.map(({ answers_url }) => answers_url)));
  const told = new Set<string>();
  /** Answers the source of the entry. Null: there are no words. */
  const tell = (one: OutsideText): string | null => {
    if (one.text.trim() === '') return null;
    if (!told.has(one.source)) {
      told.add(one.source);
      ctx.outside(one);
    }
    return one.source;
  };
  const none = { source: null, url: null, stars: null, app_version: null };

  function answersOf(row: Row): Answered | null {
    if (row.review_id !== null && row.store !== null && row.last_seen_at !== null) {
      return {
        ...none,
        what: 'review',
        // As `store.review_list` names it.
        source: tell({
          from: `A reviewer in ${storeName(row.store)}`,
          source: `store_review:${row.review_id}`,
          read_at: row.last_seen_at,
          text: wordsOf(row.review_title, row.review_body ?? ''),
        }),
        record: { kind: 'store_review', id: row.review_id },
        stars: row.stars,
        app_version: row.app_version,
      };
    }
    // What they wrote is read in the thread, which keeps on record who read it.
    if (row.mail_thread_id !== null) {
      return { ...none, what: 'mail', record: { kind: 'mail_thread', id: row.mail_thread_id } };
    }
    const { answers_url: url } = row;
    if (url === null) return null;
    const found = posts.filter((one) => one.url === url);
    const post = found.find(({ product_id }) => product_id === row.product_id);
    if (post === undefined) return { ...none, what: 'post', url, record: null };
    return {
      ...none,
      what: 'post',
      url,
      source: tell({
        from: post.author_handle ?? 'unknown',
        source: url,
        read_at: post.seen_at,
        text: wordsOf(post.title, post.extract),
      }),
      record: { kind: 'opportunity', id: post.id },
    };
  }

  const about = new Map(
    rows.map((row) => {
      const isMail = row.lead_person_id !== null || row.mail_thread_id !== null;
      const subject = row.title?.trim() ?? '';
      return [
        row.id,
        {
          to: people.get(row.lead_person_id ?? '') ?? null,
          // The title of the draft of an email is its subject: `outreach.note_send` and `thread.reply_send` send it.
          subject: isMail && subject !== '' ? subject : null,
          answers: answersOf(row),
        } satisfies AboutText,
      ] as const;
    }),
  );
  return (id) => about.get(id ?? '') ?? nothing;
}

/** What the moderators of a place said of a removal, as text from outside. Answers its source, or null. */
export function tellRemoval(
  ctx: ReadContext,
  removal: {
    readonly placement_id: string;
    readonly at: Date | string;
    readonly by_whom: string | null;
    readonly place: string | null;
    readonly reason: string | null;
    readonly rule: string | null;
  },
): string | null {
  const text = [removal.reason, removal.rule].filter((words) => (words ?? '').trim() !== '').join('\n');
  if (text === '') return null;
  const source = `placement:${removal.placement_id}:removal`;
  ctx.outside({
    from: removal.by_whom ?? removal.place ?? 'the place',
    source,
    read_at: removal.at,
    text,
  });
  return source;
}
