/** What happened to one page, from the records that say so. Chapter 09 sections 3 and 5.5, chapter 20. */
import { sql } from 'kysely';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { changesPageInSql, type SitePage } from './pages.ts';

type Kind =
  | 'content_changed'
  | 'crawled'
  | 'updated'
  | 'finding'
  | 'pull_request_opened'
  | 'change_live'
  | 'annotation';
interface Entry {
  readonly at: Date;
  readonly kind: Kind;
  readonly what: string;
  readonly by?: ActorRef;
  readonly record_id: string | null;
}

const longest = 50;
const words = (key: string): string => key.replaceAll('_', ' ');

export async function historyOf(ctx: ReadContext, page: SitePage) {
  const { trx, orgId } = ctx;
  const findings = await trx
    .selectFrom('audit_findings')
    .select(['id', 'check', 'first_failed_at'])
    .where('org_id', '=', orgId)
    .where('page_id', '=', page.id)
    .orderBy('first_failed_at', (order) => order.desc().nullsLast())
    .limit(200)
    .execute();
  const { rows: placements } = await sql<{
    id: string;
    posted_at: Date;
    pr_number: number | null;
    live_verified_at: Date | null;
    posted_by: string | null;
    recorded_by: string | null;
    recorded_via_login_id: string | null;
  }>`
    select p.id, p.posted_at, p.pr_number, p.live_verified_at, p.posted_by, p.recorded_by, p.recorded_via_login_id
    from site_pages s
      join placements p on p.org_id = s.org_id and p.product_id = s.product_id
      left join draft_versions v on v.org_id = p.org_id and v.id = p.draft_version_id
    where s.org_id = ${orgId} and s.id = ${page.id} and ${changesPageInSql}
    order by p.posted_at desc, p.id desc limit ${longest}`.execute(trx);
  const marks = await trx
    .selectFrom('annotations')
    .select(['id', 'kind', 'starts_on', 'note', 'created_by', 'created_via_login_id'])
    .where('org_id', '=', orgId)
    .where((eb) => eb.or([eb('product_id', 'is', null), eb('product_id', '=', page.product_id)]))
    .where('subject', 'in', [page.url, page.id])
    .orderBy('starts_on', 'desc')
    .limit(longest)
    .execute();
  const events = await trx
    .selectFrom('events')
    .select(['name', 'at', 'state_before', 'state_after', 'membership_id', 'login_id', 'run_id'])
    .where('org_id', '=', orgId)
    .where('record_kind', '=', 'site_page')
    .where('record_id', '=', page.id)
    .orderBy('number', 'desc')
    .limit(longest)
    .execute();

  const entries: Entry[] = [
    ...(page.content_changed_at === null
      ? []
      : [
          {
            at: page.content_changed_at,
            kind: 'content_changed' as const,
            what: 'Its content changed.',
            record_id: null,
          },
        ]),
    ...(page.last_crawled_at === null
      ? []
      : [
          {
            at: page.last_crawled_at,
            kind: 'crawled' as const,
            what: 'The search engine crawled it.',
            record_id: null,
          },
        ]),
    ...findings.flatMap(({ id, check, first_failed_at: at }) =>
      at === null
        ? []
        : [{ at, kind: 'finding' as const, what: `The check ${check} did not pass.`, record_id: id }],
    ),
    ...placements.flatMap((placement) => [
      ...(placement.pr_number === null
        ? []
        : [
            {
              at: placement.posted_at,
              kind: 'pull_request_opened' as const,
              what: `Pull request ${placement.pr_number} was opened.`,
              by: { by: placement.posted_by ?? placement.recorded_by, via: placement.recorded_via_login_id },
              record_id: placement.id,
            },
          ]),
      ...(placement.live_verified_at === null
        ? []
        : [
            {
              at: placement.live_verified_at,
              kind: 'change_live' as const,
              what: 'The change was seen live.',
              record_id: placement.id,
            },
          ]),
    ]),
    ...marks.map((mark) => ({
      at: new Date(`${mark.starts_on}T00:00:00Z`),
      kind: 'annotation' as const,
      what: mark.note === '' ? words(mark.kind) : mark.note,
      by: { by: mark.created_by, via: mark.created_via_login_id },
      record_id: mark.id,
    })),
    ...events.map((event) => ({
      at: event.at,
      kind: 'updated' as const,
      what:
        event.state_after === null || event.state_after === event.state_before
          ? 'Its settings were changed.'
          : `It is now ${words(event.state_after)}.`,
      by: { by: event.membership_id, via: event.login_id, run: event.run_id },
      record_id: null,
    })),
  ];
  const newest = entries.toSorted((a, b) => b.at.getTime() - a.at.getTime()).slice(0, longest);
  const named = await actorsOf(
    ctx,
    newest.map(({ by }) => by ?? {}),
  );
  return newest.map(({ by, ...entry }) => ({ ...entry, by: named(by ?? {}) }));
}
