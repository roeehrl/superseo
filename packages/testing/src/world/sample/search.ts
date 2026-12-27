/**
 * What people typed and which pages answered them: the pages of the three sites, the groups of their queries, the
 * rows of Search Console and Bing, the queries whose place is read, the links from elsewhere, and what the Auditor
 * found. Chapter 09, chapter 27 section 7, the screens ProductSearch and AgentReadiness.
 */
import { buildSample } from '../../builders/measurement.ts';
import {
  buildAgentTrial,
  buildAudit,
  buildAuditFinding,
  buildEarnedLink,
  buildPageSet,
  buildQueryGroup,
  buildSearchQuery,
  buildSearchRow,
  buildSitePage,
  buildTrackedQuery,
  buildVenueListing,
} from '../../builders/search_answers.ts';
import { buildInstallPath } from '../../builders/stores_oss.ts';
import { fixedId } from '../../ids.ts';
import { codonic, people } from '../index.ts';
import { facts, files, products, runs, sources, tasks } from './ids.ts';
import type { Kit } from './kit.ts';
import { byDay } from './numbers.ts';
import type { Places } from './venues.ts';

const org_id = codonic.id;
type Site = 'mrfix' | 'pad' | 'hopsesh';
const siteOf = {
  mrfix: 'https://mrfix.codonic.dev',
  pad: 'https://pad.codonic.dev',
  hopsesh: 'https://hopsesh.codonic.dev',
};
const sourceOfSite = { mrfix: sources.mrfix_site, pad: sources.pad_site, hopsesh: sources.hopsesh_site };

type PageRow = readonly [
  path: string,
  title: string,
  kind: string,
  state: string,
  index: string,
  reason?: string,
];
const pages: Readonly<Record<Site, readonly PageRow[]>> = {
  mrfix: [
    ['/', 'MrFix: plan reviews for small studios', 'home', 'ok', 'indexed'],
    ['/guides/plan-set-qa', 'Plan set QA for small studios', 'guide', 'ok', 'indexed'],
    ['/compare/draftline', 'MrFix and Draftline, compared', 'comparison', 'ok', 'indexed'],
    [
      '/guides/coordination-checklist',
      'Coordination checklist',
      'guide',
      'competing',
      'indexed',
      'Another page answers the same queries',
    ],
    [
      '/blog/drawing-coordination-checklist',
      'A drawing coordination checklist',
      'guide',
      'competing',
      'indexed',
      'Another page answers the same queries',
    ],
    [
      '/guides/clash-detection-basics',
      'Clash detection basics',
      'guide',
      'needs_refresh',
      'indexed',
      'Shown 31% less over 8 weeks',
    ],
    ['/pricing', 'Pricing', 'product', 'ok', 'indexed'],
    ['/he/', 'MrFix in Hebrew', 'home', 'ok', 'indexed'],
    [
      '/glossary/transmittal',
      'Transmittal',
      'glossary',
      'weak',
      'crawled_not_indexed',
      'It says no more than the results page does',
    ],
    ['/changelog', 'What is new', 'docs', 'new', 'unknown'],
  ],
  pad: [
    ['/', 'Pad: your tablet as a pen tablet', 'home', 'ok', 'indexed'],
    ['/guides/ipad-windows', 'iPad as a pen tablet on Windows', 'guide', 'ok', 'indexed'],
    ['/guides/pressure-settings', 'Where painting apps keep pressure', 'guide', 'ok', 'indexed'],
    ['/press', 'Press kit', 'other', 'ok', 'indexed'],
    ['/latency', 'How we measure the delay', 'docs', 'ok', 'indexed'],
  ],
  hopsesh: [
    ['/', 'hopsesh: move a session', 'home', 'ok', 'indexed'],
    ['/docs/install', 'Install', 'docs', 'ok', 'indexed'],
    ['/docs/pull', 'Pull a session', 'docs', 'ok', 'indexed'],
  ],
};

type GroupRow = readonly [
  label: string,
  intent: string,
  page: string,
  queries: readonly (readonly [text: string, clicks: number, shown: number, place: number])[],
];
const groups: Readonly<Record<Site, readonly GroupRow[]>> = {
  mrfix: [
    [
      'They have a job to do',
      'task',
      '/guides/plan-set-qa',
      [
        ['how to check drawings before submission', 118, 2_340, 4.2],
        ['plan set qa checklist', 96, 1_880, 3.8],
        ['drawing coordination checklist', 52, 2_460, 11.6],
        ['how to review drawings for errors', 44, 1_720, 7.9],
      ],
    ],
    [
      'They already know the name',
      'brand',
      '/',
      [
        ['mrfix', 139, 380, 1],
        ['mrfix plan review', 58, 190, 1],
        ['mr fix drawing check login', 34, 170, 1.2],
        ['mrfix pricing', 22, 290, 1.4],
      ],
    ],
    [
      'They are choosing a tool',
      'comparison',
      '/compare/draftline',
      [
        ['draftline alternatives', 71, 1_240, 5.1],
        ['plan review software for small firms', 49, 1_610, 8.4],
        ['sheetwise vs draftline', 21, 980, 13.2],
        ['sheetwise alternatives', 9, 1_130, 22.7],
      ],
    ],
    [
      'They want a definition',
      'definition',
      '/guides/clash-detection-basics',
      [
        ['what is a plan review', 21, 4_640, 6.3],
        ['clash detection meaning', 17, 3_050, 9.1],
        ['drawing transmittal definition', 9, 820, 8],
      ],
    ],
  ],
  pad: [
    [
      'They want to draw on a computer',
      'how_to',
      '/guides/ipad-windows',
      [
        ['use ipad as drawing tablet for pc', 168, 4_120, 4.6],
        ['ipad pen tablet windows', 91, 2_080, 6.1],
        ['draw on mac with android tablet', 40, 1_310, 9.8],
      ],
    ],
    [
      'They already know the name',
      'brand',
      '/',
      [
        ['pad codonic', 96, 210, 1],
        ['pad pen tablet app', 52, 480, 1.6],
      ],
    ],
  ],
  hopsesh: [
    [
      'They change machines',
      'problem',
      '/',
      [
        ['move coding agent session to another computer', 74, 1_240, 5.2],
        ['resume agent session on desktop', 31, 890, 8.8],
      ],
    ],
    ['They already know the name', 'brand', '/', [['hopsesh', 61, 140, 1]]],
  ],
};

export const pageId = (site: Site, path: string) => fixedId('site_page', `${site} ${path}`);

export async function seedSearch(kit: Kit, places: Places): Promise<void> {
  const { moment, day, later } = kit;
  await buildPageSet(kit, {
    id: fixedId('page_set', 'use cases'),
    org_id,
    product_id: products.mrfix,
    name: 'A page for each size of studio',
    dataset_source: 'The studios that ran a review, by their size',
    required_fields: ['size', 'reviews', 'findings'],
    completeness_min: 0.9,
    intent: 'QA before submission for a studio of their size',
    created_at: moment(20, '10:00'),
  });
  for (const site of ['mrfix', 'pad', 'hopsesh'] as const) {
    const product_id = products[site];
    const own = { org_id, product_id } as const;
    for (const [n, [path, title, kind, state, index_state, state_reason]] of pages[site].entries()) {
      await buildSitePage(kit, {
        ...own,
        id: pageId(site, path),
        source_id: sourceOfSite[site],
        url: `${siteOf[site]}${path}`,
        canonical_url: `${siteOf[site]}${path}`,
        google_canonical_url: index_state === 'indexed' ? `${siteOf[site]}${path}` : null,
        kind,
        title,
        language: path === '/he/' ? 'he' : 'en',
        repo_path: path === '/' ? 'site/index.md' : `site${path.replace(/\/$/, '/index')}.md`,
        state,
        state_reason: state_reason ?? '',
        index_state,
        index_checked_at: moment(1, '02:10'),
        last_crawled_at: moment(2 + n, '03:00'),
        last_fetched_at: moment(1, '02:10'),
        content_changed_at: moment(
          site === 'hopsesh' ? 20 : ([41, 41, 4, 90, 88, 80, 74, 52, 70, 2][n] ?? 30),
          '12:00',
        ),
        content_hash: fixedId('content', `${site} ${path}`),
        created_at: moment(site === 'hopsesh' ? 29 : 70, '09:20'),
      });
    }
    for (const [label, intent, page, queries] of groups[site]) {
      const group_id = fixedId('query_group', `${site} ${label}`);
      await buildQueryGroup(kit, {
        ...own,
        id: group_id,
        label,
        intent,
        branded: intent === 'brand',
        page_id: pageId(site, page),
        created_at: moment(28, '10:00'),
      });
      for (const [text, clicks, shown, place] of queries) {
        await buildSearchQuery(kit, { ...own, text, group_id, created_at: moment(28, '10:00') });
        const byClick = byDay(kit, { now: clicks, before: Math.round(clicks * 0.87), lag: 3 });
        const byShow = new Map(
          byDay(kit, { now: shown, before: Math.round(shown * 0.82), lag: 3 }).map(({ ago, value }) => [
            ago,
            value,
          ]),
        );
        for (const { ago, value } of byClick) {
          const impressions = Math.max(byShow.get(ago) ?? 0, value);
          if (impressions === 0) continue;
          await buildSearchRow(later, {
            ...own,
            date: day(ago),
            query: text,
            page: `${siteOf[site]}${page}`,
            clicks: value,
            impressions,
            position: (place + ago / 60).toFixed(1),
            data_state: ago < 6 ? 'fresh' : 'final',
            fetched_at: moment(Math.max(ago - 3, 0), '05:40'),
          });
        }
      }
    }
    const totals = { mrfix: [940, 31_200], pad: [610, 18_400], hopsesh: [290, 9_700] }[site] as [
      number,
      number,
    ];
    const parts: readonly (readonly [string, readonly (readonly [string, number])[]])[] = [
      [
        'page',
        pages[site]
          .slice(0, 7)
          .map(
            ([path], n) =>
              [`${siteOf[site]}${path}`, [0.23, 0.41, 0.13, 0.05, 0.03, 0.03, 0.03][n] ?? 0.02] as const,
          ),
      ],
      [
        'country',
        [
          ['nor', 0.31],
          ['swe', 0.22],
          ['dnk', 0.17],
          ['usa', 0.16],
          ['deu', 0.08],
        ],
      ],
      [
        'device',
        [
          ['DESKTOP', 0.68],
          ['MOBILE', 0.29],
          ['TABLET', 0.03],
        ],
      ],
    ];
    for (const [column, shares] of parts) {
      for (const [name, share] of shares) {
        const shown = new Map(
          byDay(kit, {
            now: Math.round(totals[1] * share),
            before: Math.round(totals[1] * share * 0.82),
            lag: 3,
          }).map(({ ago, value }) => [ago, value]),
        );
        for (const { ago, value } of byDay(kit, {
          now: Math.round(totals[0] * share),
          before: Math.round(totals[0] * share * 0.9),
          lag: 3,
        })) {
          if (ago > 60) continue;
          await buildSearchRow(later, {
            ...own,
            date: day(ago),
            query: null,
            [column]: name,
            clicks: value,
            impressions: Math.max(shown.get(ago) ?? 0, value),
            position: '11.4',
            data_state: ago < 6 ? 'fresh' : 'final',
            fetched_at: moment(Math.max(ago - 3, 0), '05:40'),
          });
        }
      }
    }
  }
  for (const [text, clicks, shown] of [
    ['mrfix', 22, 61],
    ['how to check drawings before submission', 14, 402],
  ] as const) {
    const byShow = new Map(
      byDay(kit, { now: shown, before: shown, lag: 4 }).map(({ ago, value }) => [ago, value]),
    );
    for (const { ago, value } of byDay(kit, { now: clicks, before: clicks, lag: 4 })) {
      await buildSearchRow(later, {
        org_id,
        product_id: products.mrfix,
        source: 'bing',
        date: day(ago),
        query: text,
        page: `${siteOf.mrfix}/`,
        clicks: value,
        impressions: Math.max(byShow.get(ago) ?? 0, value),
        position: '7.0',
        data_state: 'final',
        fetched_at: moment(Math.max(ago - 4, 0), '06:10'),
      });
    }
  }
  await seedTracked(kit);
  await seedEarned(kit);
  await seedAudits(kit);
  await seedOpenSource(kit, places);
}

/** The queries whose place is read from the results page. */
async function seedTracked(kit: Kit): Promise<void> {
  const setting = { country: 'NO', language: 'en', device: 'desktop' };
  const tracked = [
    ['mrfix', 'how to check drawings before submission', [6, 5, 4, 4]],
    ['mrfix', 'sheetwise alternatives', [31, 26, 23, 22]],
    ['mrfix', 'plan review software for small firms', [9, 9, 12, 8]],
    ['hopsesh', 'move coding agent session to another computer', [14, 9, 6, 5]],
  ] as const;
  for (const [site, text, read] of tracked) {
    const id = fixedId('tracked_query', text);
    await buildTrackedQuery(kit, {
      id,
      org_id,
      product_id: products[site],
      text,
      setting,
      added_by: people.dana.membershipId,
      created_at: kit.moment(29, '10:00'),
    });
    for (const [n, position] of read.entries()) {
      const at = kit.moment(22 - n * 7, '03:30');
      await buildSample(kit, {
        org_id,
        product_id: products[site],
        kind: 'web_rank',
        tracked_query_id: id,
        engine: 'google',
        setting,
        state: 'ok',
        sampled_at: at,
        asked_at: at,
        created_at: at,
        in_top10: position <= 10,
        position,
        result_url: `${siteOf[site]}${site === 'mrfix' ? '/guides/plan-set-qa' : '/'}`,
        ai_overview_shown: n % 2 === 0,
        confirmed: true,
        duration_ms: 8_400,
        cost_micros: 1_900,
      });
    }
  }
  await buildTrackedQuery(kit, {
    org_id,
    product_id: products.mrfix,
    text: 'glossary transmittal',
    setting,
    state: 'removed',
    removed_at: kit.moment(9, '10:00'),
    removed_by: people.omar.membershipId,
    created_at: kit.moment(28, '10:00'),
  });
}

async function seedEarned(kit: Kit): Promise<void> {
  const earned = [
    ['mrfix', 'https://structures.example/checking-sheets', false, null, 6],
    ['mrfix', 'https://university.example/building/reading-list', true, 'follow', 8],
    ['mrfix', 'https://community.example/t/plan-review', true, 'nofollow', 14],
    ['mrfix', 'https://newsletter.example/tools-for-studios', true, 'follow', 34],
    ['mrfix', 'https://tools.example/architects', true, 'nofollow', 55],
    ['pad', 'https://drawing.example/tablets-compared', true, 'follow', 20],
    ['pad', 'https://videos.example/watch/four-tablets', false, null, 12],
    ['hopsesh', 'https://lists.example/cli', true, 'follow', 25],
    ['hopsesh', 'https://terminal.example/issue-41', true, 'follow', 4],
  ] as const;
  for (const [n, [site, from_url, linked, rel, days]] of earned.entries()) {
    await buildEarnedLink(kit, {
      org_id,
      product_id: products[site],
      from_url,
      linked,
      to_url: linked ? `${siteOf[site]}/${site === 'mrfix' ? 'guides/plan-set-qa' : ''}` : null,
      rel,
      found_by: linked ? 'search_console' : 'web_search',
      first_seen: kit.moment(days, '05:40'),
      last_seen: kit.moment(1, '05:40'),
      created_at: kit.moment(days, '05:40'),
      about_product: linked ? null : true,
      ...(n === 0 ? { marked_by: people.dana.membershipId } : {}),
    });
  }
}

type Found = readonly [
  check: string,
  result: string,
  what: string,
  more?: Partial<Parameters<typeof buildAuditFinding>[1]> & { readonly page?: string },
];

async function seedAudits(kit: Kit): Promise<void> {
  const { moment } = kit;
  const audit = async (
    key: string,
    site: Site,
    engine: string,
    source_id: string,
    days: number,
    pages_read: number,
    found: readonly Found[],
    run_id: string | null = null,
  ) => {
    const id = fixedId('audit', key);
    const started_at = moment(days, '02:07');
    const ids = found.map((_, n) => fixedId('audit_finding', `${key} ${n}`));
    await buildAudit(kit, {
      id,
      org_id,
      product_id: products[site],
      source_id,
      engine,
      run_id,
      started_at,
      finished_at: new Date(started_at.getTime() + 192_000),
      results: found.map(([, result], n) => ({ finding_id: ids[n], result })) as never,
      pages_read,
      created_at: started_at,
    });
    for (const [n, [check, result, what, more = {}]] of found.entries()) {
      const { page, ...values } = more;
      await buildAuditFinding(kit, {
        id: ids[n] as string,
        org_id,
        product_id: products[site],
        audit_id: id,
        engine,
        check,
        result,
        severity: result === 'fail' ? 'high' : result === 'warn' ? 'low' : '',
        page_id: page === undefined ? null : pageId(site, page),
        evidence: { address: page === undefined ? siteOf[site] : `${siteOf[site]}${page}`, what },
        ...(result === 'fail' || result === 'warn'
          ? { fix: 'pull_request', first_failed_at: started_at }
          : {}),
        created_at: started_at,
        ...values,
      });
    }
  };
  await audit('mrfix older', 'mrfix', 'search', sources.mrfix_site, 29, 41, [
    ['canonical', 'pass', 'Each page names itself'],
    [
      'image_size',
      'fail',
      'The cover image has no width and height',
      { page: '/guides/plan-set-qa', state: 'fixed' },
    ],
  ]);
  await audit('mrfix', 'mrfix', 'search', sources.mrfix_site, 1, 42, [
    ['sitemap_dates', 'fail', 'All 42 addresses carry today’s date as their last change'],
    [
      'layout_shift',
      'fail',
      'The cover image has no width and height, so the text jumps while it loads: 0.19 on phones',
      { page: '/guides/plan-set-qa', state: 'task_queued', task_id: tasks.qa_page },
    ],
    [
      'language_pairs',
      'fail',
      'Four Hebrew pages point to their English version, and English does not point back',
      { page: '/he/' },
    ],
    [
      'canonical',
      'warn',
      'Two checklist pages each name themselves',
      { page: '/guides/coordination-checklist' },
    ],
    [
      'structured_data',
      'warn',
      'Question-and-answer markup is no longer shown by Google',
      {
        page: '/pricing',
        state: 'dismissed',
        dismissed_at: moment(0, '08:10'),
        dismissed_by: people.dana.membershipId,
        dismissed_reason: 'We keep the questions for people',
      },
    ],
    ['page_size', 'pass', 'The largest page has 214 KB'],
    ['robots', 'pass', 'Search crawlers are let in'],
  ]);
  await audit('mrfix answers', 'mrfix', 'answers', sources.mrfix_site, 1, 42, [
    ['answer_crawlers', 'pass', 'The five crawlers of the answer engines are let in'],
    [
      'plain_answer',
      'warn',
      'The first paragraph does not answer the question of the title',
      { page: '/guides/clash-detection-basics' },
    ],
  ]);
  await audit(
    'hopsesh',
    'hopsesh',
    'oss',
    sources.hopsesh_repository,
    0,
    18,
    [
      ['readme_first_screen', 'pass', 'What it does in line 1, the install line by line 9'],
      ['social_preview', 'fail', 'A link to the repository shows the grey card of GitHub', { fix: 'person' }],
      ['topics', 'warn', '12 of 20 topics are used', { fix: 'person' }],
      ['licence', 'pass', 'MIT'],
    ],
    runs.readme_audit,
  );
  await audit('hopsesh answers', 'hopsesh', 'answers', sources.hopsesh_repository, 1, 18, [
    [
      'markdown_pages',
      'fail',
      'Coding agents ask for Markdown and get 41 KB of markup',
      { state: 'task_queued', task_id: tasks.hop_readme },
    ],
    ['llms_txt', 'fail', 'There is no llms.txt, and coding agents read the documentation'],
    ['help_on_every_command', 'pass', 'All 7 commands print their usage'],
    [
      'no_terminal',
      'could_not_check',
      'The first run waits for a key',
      { result_reason: 'The test container has no terminal' },
    ],
  ]);
  await audit('pad', 'pad', 'stores', sources.pad_app_store, 1, 1, [
    ['subtitle_repeats_name', 'warn', '“tablet” is in the name and in the subtitle', { fix: 'listing_edit' }],
    [
      'screenshots_version',
      'fail',
      'Screenshots 4 and 5 show the toolbar of Pad 2.3',
      { fix: 'listing_edit' },
    ],
    ['privacy_answers', 'pass', 'The answers agree with what the app does'],
  ]);
}

/** How hopsesh reaches people who never open its site: package managers, lists and coding agents. */
async function seedOpenSource(kit: Kit, places: Places): Promise<void> {
  const { moment } = kit;
  const own = { org_id, product_id: products.hopsesh } as const;
  const tag = 'v0.8.2';
  await buildInstallPath(kit, {
    ...own,
    id: fixedId('install_path', 'tap'),
    kind: 'homebrew_tap',
    name: 'codonic/tap/hopsesh',
    install_line: 'brew trust codonic/tap && brew install codonic/tap/hopsesh',
    check_command: 'hopsesh --version',
    state: 'live',
    last_tested_at: moment(2, '11:20'),
    metric_source_id: fixedId('metric_source', 'hopsesh_packages'),
    tested_systems: [
      { system: 'macOS 15', result: 'passed', output: null, tag },
      { system: 'Ubuntu 24.04', result: 'passed', output: null, tag },
    ] as never,
    created_at: moment(29, '10:00'),
  });
  await buildInstallPath(kit, {
    ...own,
    id: fixedId('install_path', 'bucket'),
    kind: 'scoop_bucket',
    name: 'codonic/hopsesh',
    install_line: 'scoop bucket add codonic https://github.com/codonic/scoop && scoop install hopsesh',
    check_command: 'hopsesh --version',
    state: 'broken',
    last_tested_at: moment(2, '11:24'),
    tested_systems: [
      {
        system: 'Windows 11',
        result: 'failed',
        output: 'hash check failed for hopsesh_0.8.2_windows_amd64.zip',
        tag,
      },
    ] as never,
    created_at: moment(28, '10:00'),
  });
  await buildInstallPath(kit, {
    ...own,
    kind: 'homebrew_core',
    name: 'hopsesh',
    state: 'gate_not_met',
    created_at: moment(28, '10:00'),
  });
  await buildInstallPath(kit, { ...own, kind: 'npm', name: 'hopsesh', created_at: moment(20, '10:00') });
  const listings = [
    [
      'hopsesh',
      places.homebrew,
      'registry',
      'listed',
      'https://github.com/codonic/homebrew-tap',
      { version: { text: '0.8.2', against: 'agrees', fact_id: null } },
    ],
    ['hopsesh', places.alternativeto, 'directory', 'submitted', null, {}],
    ['mrfix', places.g2, 'review_site', 'submitted', null, {}],
    [
      'mrfix',
      places.capterra,
      'review_site',
      'listed',
      'https://www.capterra.com/p/mrfix',
      {
        tagline: {
          text: 'Plan reviews for small studios',
          against: 'agrees',
          fact_id: facts.studios_3_to_20,
        },
      },
    ],
    [
      'mrfix',
      places.saashub,
      'directory',
      'out_of_date',
      'https://www.saashub.com/mrfix',
      { tagline: { text: 'Drawing checks', against: 'differs', fact_id: null } },
    ],
    ['pad', places.alternativeto, 'directory', 'absent', null, {}],
    ['pad', places.product_hunt, 'directory', 'rejected', null, {}],
  ] as const;
  for (const [site, venue_id, kind, state, url, facts_shown] of listings) {
    await buildVenueListing(kit, {
      org_id,
      product_id: products[site],
      venue_id,
      kind,
      state,
      url,
      facts_shown,
      state_reason:
        state === 'out_of_date'
          ? 'It shows the line of last year'
          : state === 'rejected'
            ? 'It was launched there before'
            : null,
      checked_at: moment(1, '03:00'),
      created_at: moment(26, '10:00'),
    });
  }
  const trials = [
    ['claude-code', 'install', 'succeeded', 144_000, 340_000, 3],
    ['codex', 'install', 'succeeded', 190_000, 460_000, 3],
    ['cursor', 'install', 'stopped', 227_000, 580_000, 3],
    ['claude-code', 'pick', 'named_not_picked', 98_000, 210_000, 2],
  ] as const;
  for (const [n, [agent, kind, result, duration_ms, cost_micros, days]] of trials.entries()) {
    const started_at = moment(days, `03:${20 + n * 6}`);
    await buildAgentTrial(kit, {
      ...own,
      id: fixedId('agent_trial', `${agent} ${kind}`),
      agent,
      kind,
      result,
      instruction:
        kind === 'install'
          ? 'Install hopsesh and bring my last session over from my laptop.'
          : 'I want to go on with my session on another computer. Find me a tool.',
      check_command: kind === 'install' ? 'hopsesh list --json' : null,
      release_tag: tag,
      started_at,
      finished_at: new Date(started_at.getTime() + duration_ms),
      duration_ms,
      cost_micros,
      stopped_at: result === 'stopped' ? 'hopsesh pull opened a list and waited for a key' : null,
      transcript: result === 'stopped' ? files.trace : null,
      asked_by: people.lin.membershipId,
      created_at: started_at,
    });
  }
}
