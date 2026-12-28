/** The mechanical rules of a change to the product's own site. Chapter 09 section 10. */
import { checkThresholds } from '@superseo/api-contract/manifest/guardrails';
import { type CheckInput, isOwnLink, isPage } from '../input.ts';
import { type Flag, flag, listed } from '../result.ts';
import type { ChangedFile } from '../shapes.ts';
import { plainWords } from '../text/fold.ts';
import { detectLanguage } from '../text/language.ts';
import { addressAttributes, hostOf, isUnder } from '../text/links.ts';
import { visibleText } from '../text/markup.ts';
import { overlap, shingles } from '../text/measure.ts';
import { stem } from './store.ts';

export const pagesPerPullRequestMost = 50;
/** Two pages that share this much, with their own keyword left out of both, are one page twice. */
const variantOverlap = 0.8;

const nameWords = (file: ChangedFile): string[] =>
  plainWords((file.path.split('/').pop() ?? file.path).replace(/\.[a-z]+$/i, '').replaceAll('-', ' ')).map(
    stem,
  );

function bodyWithoutKeyword(file: ChangedFile): string[] {
  const own = new Set(nameWords(file));
  return plainWords(visibleText(file.after ?? '')).filter((word) => !own.has(stem(word)));
}

function variantPages(input: CheckInput, pages: readonly ChangedFile[]): Flag[] {
  const flags: Flag[] = [];
  const sets = new Map((input.site?.page_sets ?? []).map((set) => [set.id, set.dataset_source]));
  for (const page of pages) {
    if (page.page_set_id != null && (sets.get(page.page_set_id) ?? '').trim() === '')
      flags.push(
        flag('variant_pages', page.path, 'This page belongs to a set that has no dataset behind it.'),
      );
  }
  const size = checkThresholds.near_duplicate_shingle_words;
  const read = pages
    .filter(({ before }) => before === null)
    .map((file) => ({ file, runs: shingles(bodyWithoutKeyword(file), size) }));
  const twins = new Set<string>();
  for (const [at, one] of read.entries())
    for (const other of read.slice(at + 1))
      if (
        one.runs.size > 1 &&
        overlap(one.runs, other.runs) >= variantOverlap &&
        !twins.has(other.file.path)
      ) {
        twins.add(other.file.path);
        flags.push(
          flag(
            'variant_pages',
            other.file.path,
            `This page differs from ${one.file.path} only by its keyword.`,
          ),
        );
      }
  return flags;
}

/** Every form in which a page states its own date. */
const dates =
  /\b\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?\b|\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b|\b(?:\d{1,2}\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s+\d{1,2},?)?\s+\d{4}\b/gi;

function datesOnly(pages: readonly ChangedFile[]): Flag[] {
  const plain = (text: string) => text.replace(dates, 'DATE').replace(/\s+/g, ' ').trim();
  return pages
    .filter(
      ({ before, after }) =>
        before !== null && after !== null && before !== after && plain(before) === plain(after),
    )
    .map(({ path }) =>
      flag('dates_only', path, 'Only the date of this page changes. Change its content, or leave its date.'),
    );
}

const languageInPath = (path: string): string | null =>
  /(?:^|\/)([a-z]{2})(?:[-_][A-Za-z]{2})?\//.exec(path)?.[1] ?? null;
const languages = new Set(
  'ar bg ca cs da de el en es et fa fi fr he hi hr hu id it ja ko lt lv ms nl no pl pt ro ru sk sl sr sv th tr uk vi zh'.split(
    ' ',
  ),
);

export function languageOfPage(file: ChangedFile): string | null {
  const stated = file.language ?? /<html\b[^>]*\blang\s*=\s*["']([a-z]{2})/i.exec(file.after ?? '')?.[1];
  if (stated != null) return stated.toLowerCase().slice(0, 2);
  const inPath = languageInPath(file.path);
  if (inPath !== null && languages.has(inPath)) return inPath;
  return detectLanguage(visibleText(file.after ?? ''));
}

function oneLanguage(input: CheckInput, pages: readonly ChangedFile[]): Flag[] {
  const found = [...new Set(pages.map(languageOfPage).filter((language) => language !== null))].sort();
  const asked = (input.draft.language ?? input.version.language)?.toLowerCase().slice(0, 2);
  const others = asked === undefined ? found.slice(1) : found.filter((language) => language !== asked);
  return others.length === 0
    ? []
    : [
        flag(
          'bulk_translation',
          listed(found),
          'A task has one language and one named reader. Give each language a task of its own.',
        ),
      ];
}

const affiliate = /[?&](?:ref|aff|affiliate|affiliate_id|partner|via|tag)=/i;

function paidLinks(input: CheckInput, pages: readonly ChangedFile[]): Flag[] {
  return pages.flatMap(({ after, before, paid_hosts, path }) =>
    [...(after ?? '').matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].flatMap(([whole, attributes = '']) => {
      if ((before ?? '').includes(whole)) return [];
      const url = (addressAttributes(attributes)[0] ?? '').replace(/^[/\\]{2}/, 'https://');
      const host = /^https?:/i.test(url) ? hostOf(url) : null;
      if (host === null || isOwnLink(input, url)) return [];
      const isPaid = isUnder(host, paid_hosts ?? []) || affiliate.test(url);
      const isMarked = /\brel\s*=\s*["'][^"']*\b(?:sponsored|nofollow)\b/i.test(attributes);
      return isPaid && !isMarked
        ? [flag('paid_link_unmarked', url, `A paid link in ${path} is not marked "sponsored" or "nofollow".`)]
        : [];
    }),
  );
}

const isInside = (path: string, folder: string): boolean => {
  const plain = folder.replace(/^\.?\//, '').replace(/\/+$/, '');
  return plain !== '' && (path === plain || path.startsWith(`${plain}/`));
};

/** A path that climbs is outside whatever it begins with. */
const climbs = (path: string): boolean =>
  path.startsWith('/') || path.includes('\\') || path.split('/').includes('..');

export function siteRules(input: CheckInput): Flag[] {
  const files = input.version.change_set ?? [];
  const pages = files.filter(isPage);
  const flags = [
    ...variantPages(input, pages),
    ...datesOnly(pages),
    ...oneLanguage(input, pages),
    ...paidLinks(input, pages),
  ];
  if (pages.length > pagesPerPullRequestMost)
    flags.push(
      flag(
        'pull_request_too_big',
        '',
        `${pages.length} of ${pagesPerPullRequestMost} pages in one pull request. Split it.`,
      ),
    );
  for (const { path } of files)
    if (climbs(path) || !(input.site?.pr_paths ?? []).some((folder) => isInside(path, folder)))
      flags.push(
        flag('outside_pr_paths', path, `${path} is outside the folders agreed for this repository.`),
      );
  for (const { path } of pages)
    if (input.site?.tool_results[path] === 'fail')
      flags.push(flag('tool_works', path, 'The Auditor used this tool page and it did not do what it says.'));
  return flags;
}
