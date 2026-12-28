/**
 * A placement that is a pull request. Chapter 21 section 9: it is `recorded` when it is opened, `live` when it is
 * merged and its page shows the change (19 section 7, step 9), and `removed` when it is closed without a merge. How an open one ends is read by
 * the jobs that follow pull requests, so a check that a person asks for wakes them.
 */

import { changesOf } from '@superseo/api/domain/sources/pull-requests';
import type { ChangedFile } from '@superseo/guardrails/shapes';
import { sql } from 'kysely';
import type { JobContext } from '../context.ts';
import type { Later } from '../define.ts';
import { readPage } from '../reading/page.ts';
import { isLater } from '../reading/session.ts';
import { plain } from '../site_jobs/markup.ts';
import type { Look } from './look.ts';
import { plainText } from './text.ts';

interface PullRequest {
  readonly id: string;
  readonly route: string;
  readonly pr_state: string | null;
  readonly product_id: string | null;
  readonly venue_id: string;
  readonly task_id: string | null;
  readonly draft_version_id: string | null;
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

interface ToSee {
  readonly url: string;
  readonly files: readonly Pick<ChangedFile, 'before' | 'after'>[];
}

/** The pages of the site that the files are the source of, and else the one that the fixed finding was about. */
async function pagesOf(
  ctx: JobContext,
  org_id: string,
  row: PullRequest,
): Promise<{ readonly pages: readonly ToSee[]; readonly has_files: boolean }> {
  return ctx.inOrg(org_id, async ({ trx }) => {
    const version =
      row.draft_version_id === null
        ? undefined
        : await trx
            .selectFrom('draft_versions')
            .select('change_set')
            .where('org_id', '=', org_id)
            .where('id', '=', row.draft_version_id)
            .executeTakeFirst();
    const files = changesOf(version);
    const { rows: known } = await sql<{ url: string; repo_path: string | null; is_finding: boolean }>`
      select p.url, p.repo_path, false as is_finding from site_pages p
        where p.org_id = ${org_id} and p.product_id = ${row.product_id}
          and p.repo_path = any(${files.map(({ path }) => path)}::text[])
      union all
      select p.url, null, true from audit_findings f
        join site_pages p on p.org_id = f.org_id and p.id = f.page_id
        where f.org_id = ${org_id} and f.task_id = ${row.task_id}
      order by url`.execute(trx);
    const pages = new Map<string, ChangedFile[]>();
    const add = (url: string, file: ChangedFile) => {
      if (/^https?:/i.test(url)) pages.set(url, [...new Set([...(pages.get(url) ?? []), file])]);
    };
    for (const file of files) {
      if (file.url != null) add(file.url, file);
      for (const page of known) if (page.repo_path === file.path) add(page.url, file);
    }
    const finding = known.find(({ is_finding }) => is_finding);
    const own: ToSee[] = [...pages].map(([url, changed]) => ({ url, files: changed }));
    return {
      pages: own.length > 0 || finding === undefined ? own : [{ url: finding.url, files }],
      has_files: files.length > 0,
    };
  });
}

/** What is written in a line of a source file, without what only its language needs. */
function phrasesOf(source: string | null): string[] {
  if (source === null) return [];
  const words = source
    // What stands in the quotes of an attribute, or of a string, can be shown: a title, a description.
    .replaceAll(/"((?:[^"\\\n]|\\.)*)"|`([^`]*)`/g, '\n$1$2\n')
    .replaceAll(/<[^>\n]*>|[{}<>]/g, '\n')
    .replaceAll(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replaceAll(/^\s*(?:[-*+>]|#{1,6}|\d+\.)\s+/gm, '')
    .replaceAll(/^\s*[\w-]+:\s+/gm, '')
    .replaceAll(/[*_`]+/g, '');
  return words.split('\n').flatMap((line) => {
    const said = plain(line)
      .trim()
      .replace(/^'|'[,;]?$/g, '');
    // A line with these is a line of a program.
    return /[;=]|=>|\)\s*$|^(?:import|export|const|let|return)\b/.test(said) || plainText(said).length < 3
      ? []
      : [said];
  });
}
const wordsOfPhrase = 3;
const long = (phrases: readonly string[]): readonly string[] => {
  const told = phrases.filter((phrase) => phrase.split(/\s+/).length >= wordsOfPhrase);
  return told.length > 0 ? told : phrases;
};

/** Whether the page shows what the files changed. Null: the change is nothing that a page says in words. */
export function showsChange(shown: string, files: ToSee['files']): boolean | null {
  const page = plainText(shown);
  const has = (phrase: string) => page.includes(plainText(phrase));
  const before = plainText(files.map((file) => file.before ?? '').join('\n'));
  const after = plainText(files.map((file) => file.after ?? '').join('\n'));
  const added = long(
    files.flatMap((file) => phrasesOf(file.after)).filter((phrase) => !before.includes(plainText(phrase))),
  );
  // A phrase may be a note of the source, or stand on the page in pieces, so half of them is enough.
  if (added.length > 0) return added.filter(has).length * 2 >= added.length;
  const taken = long(
    files.flatMap((file) => phrasesOf(file.before)).filter((phrase) => !after.includes(plainText(phrase))),
  );
  return taken.length === 0 ? null : !taken.some(has);
}

/** `look` null: it is merged, and what the site shows is not the change yet. */
export interface PullRequestLook {
  readonly look: Extract<Look, { kind: 'seen' }> | null;
  readonly note: string | null;
}
const pagesMost = 5;

/** Null: there is nothing to look at now. */
export async function pullRequestLook(
  ctx: JobContext,
  org_id: string,
  row: PullRequest,
  key: string,
): Promise<PullRequestLook | Later | null> {
  if (row.pr_state === 'open') {
    await askForItsEnd(ctx, org_id, row);
    return null;
  }
  if (row.pr_state !== 'merged') return null;
  const seen = (by: 'api' | 'listener', url: string, text: string, note: string | null): PullRequestLook => ({
    look: {
      kind: 'seen',
      by,
      url,
      text: null,
      is_cut_out: true,
      is_as_said: null,
      author: null,
      has_link: null,
      numbers: {},
      capture: { text, screenshot_key: null },
    },
    note,
  });
  const { pages, has_files } = await pagesOf(ctx, org_id, row);
  const [first] = pages;
  // GitHub said that it is merged, and what is merged is in the repository.
  if (first === undefined) {
    return seen('api', row.url, '', has_files ? 'No page of the site is known for its files' : null);
  }
  let text = '';
  let isTold = false;
  for (const [n, { url, files }] of pages.slice(0, pagesMost).entries()) {
    const page = await readPage(ctx, {
      org_id,
      url,
      browser: { product_id: row.product_id, venue_id: row.venue_id, key: `${key}:${n}` },
    });
    if (isLater(page)) return page;
    const isGone = !page.ok && page.reason === 'not_found';
    if (isGone && files.length > 0 && files.every(({ after }) => after === null)) {
      isTold = true;
      continue;
    }
    if (!page.ok) return { look: null, note: `${url}: ${page.detail}` };
    const shown = `${page.title ?? ''}\n${page.text.text}\n${plain(page.markup ?? '')}`;
    const shows = showsChange(shown, files);
    if (shows === false) return { look: null, note: url };
    if (shows === true) isTold = true;
    text ||= page.text.text;
  }
  return seen(
    'listener',
    first.url,
    text,
    isTold ? null : 'What it changed is nothing that a page says in words',
  );
}
