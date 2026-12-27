/**
 * A placement that is a pull request. Chapter 21 section 9: it is `recorded` when it is opened, `live` when it is
 * merged and the page was fetched, and `removed` when it is closed without a merge. How an open one ends is read by
 * the jobs that follow pull requests, so a check that a person asks for wakes them.
 */
import { sql } from 'kysely';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { readPage } from '../reading/page.ts';
import { isLater } from '../reading/session.ts';
import type { Look } from './look.ts';

interface PullRequest {
  readonly id: string;
  readonly route: string;
  readonly pr_state: string | null;
  readonly product_id: string | null;
  readonly venue_id: string;
  readonly task_id: string | null;
  readonly url: string;
}

const repositoryOf = (url: string): string | null =>
  /github\.com\/([^/]+\/[^/]+)\/pull\//.exec(url)?.[1] ?? null;

async function askForItsEnd(ctx: JobContext, org_id: string, row: PullRequest): Promise<void> {
  await ctx.inOrg(org_id, async (call) => {
    if (row.route === 'by_hand') {
      await call.enqueue({
        kind: 'collect.list_pull_request',
        payload: { placement_id: row.id },
        key: `collect.list_pull_request:${row.id}`,
      });
      return;
    }
    const { rows } = await sql<{ id: string }>`
      select id from product_sources where org_id = ${org_id} and product_id = ${row.product_id}
        and kind = 'repository' and removed_at is null
        and lower(repository) = lower(${repositoryOf(row.url)}) limit 1`.execute(call.trx);
    const id = rows[0]?.id;
    if (id === undefined) return;
    await call.enqueue({
      kind: 'collect.github_activity',
      payload: { product_source_id: id },
      key: `collect.github_activity:${id}`,
    });
  });
}

/** The page that the change is on. Null: it is on no page of the site, and the repository shows it. */
async function pageOf(ctx: JobContext, org_id: string, taskId: string | null): Promise<string | null> {
  if (taskId === null) return null;
  return ctx.inOrg(org_id, async ({ trx }) => {
    const { rows } = await sql<{ url: string }>`
      select p.url from audit_findings f join site_pages p on p.org_id = f.org_id and p.id = f.page_id
      where f.org_id = ${org_id} and f.task_id = ${taskId} limit 1`.execute(trx);
    return rows[0]?.url ?? null;
  });
}

/** Null: there is nothing to look at now. */
export async function pullRequestLook(
  ctx: JobContext,
  org_id: string,
  row: PullRequest,
  key: string,
): Promise<Look | Later | null> {
  if (row.pr_state === 'open') {
    await askForItsEnd(ctx, org_id, row);
    return null;
  }
  if (row.pr_state !== 'merged') return null;
  const seen = (url: string, text: string): Look => ({
    kind: 'seen',
    by: 'api',
    url,
    text: null,
    is_whole: false,
    author: null,
    has_link: null,
    numbers: {},
    capture: { text, screenshot_key: null },
  });
  const address = await pageOf(ctx, org_id, row.task_id);
  // GitHub said that it is merged, and what is merged is in the repository.
  if (address === null) return seen(row.url, '');
  const page = await readPage(ctx, {
    org_id,
    url: address,
    browser: { product_id: row.product_id, venue_id: row.venue_id, key },
  });
  if (isLater(page)) return page;
  if (page.ok) return { ...seen(page.url, page.text.text), by: 'listener' } as Look;
  return page.reason === 'not_found'
    ? { kind: 'missed', by: 'listener', note: `The page ${address} is not there` }
    : { kind: 'unread', by: 'listener', note: page.detail };
}
