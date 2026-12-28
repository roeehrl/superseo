/** Takes a picture of a screen and of its mockup at the same size. scripts/screen-shot.sh says how to call it. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { type Browser, chromium, type Page } from '@playwright/test';
import { pagesBefore } from '../../../../packages/screens/src/define/outside-pages.ts';
import { codonic, people, staff } from '../../../../packages/testing/src/world/index.ts';
import { sampleIds } from '../../../../packages/testing/src/world/sample/index.ts';
import { adminScreens } from '../../../admin/src/gui/screens.ts';
import { screens } from '../../src/gui/screens.ts';
import type { AppName } from './addresses.ts';
import { browserOptions } from './browser.ts';
import { prepareBuilds, prepareServices } from './build.ts';
import { createVisitors } from './people.ts';
import { type Fill, type Platform, type Someone, startPlatform } from './platform.ts';
import { createProblems } from './problems.ts';

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const folder = at('../../dist/shots');
const fonts = at('../../../../packages/ui/fonts/web');

interface Mockup {
  readonly file: string;
  readonly width: number;
  /** Null: as high as what is in it. */
  readonly height: number | null;
}
interface Target {
  readonly name: string;
  readonly app: AppName;
  readonly address: string;
  readonly phone: boolean;
  /** A page before a session. Whoever has one is sent on from it. */
  readonly before: boolean;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    night: { type: 'boolean', default: false },
    sample: { type: 'boolean', default: false },
    app: { type: 'string' },
    as: { type: 'string' },
    at: { type: 'string' },
  },
});

/** Every page of that name. The first one is taken where `--app` does not say, and that is the main app's. */
function pagesOf(name: string): Target[] {
  const before = (['main', 'admin'] as const).flatMap((server) =>
    pagesBefore(server)
      .filter((page) => page.name === name)
      .map(({ addresses: [address = ''] }) => ({
        name,
        app: server === 'main' ? ('app' as const) : ('admin' as const),
        address,
        phone: false,
        before: true,
      })),
  );
  if (before.length > 0) return before;
  return [
    ...screens
      .filter((screen) => screen.name === name)
      .map(({ address, shell }) => ({
        name,
        app: 'app' as const,
        address,
        phone: shell === 'phone',
        before: false,
      })),
    ...adminScreens
      .filter((screen) => screen.name === name)
      .map(({ path }) => ({ name, app: 'admin' as const, address: path, phone: false, before: false })),
  ];
}

function find(name: string): Target {
  const target = pagesOf(name).find(({ app }) => values.app === undefined || app === values.app);
  if (target === undefined) throw new Error(`No ${values.app ?? 'app'} has a screen ${name}`);
  return target;
}

/** Where the id in an address comes from: the first record of Codonic, as the sample world makes it. */
const recordOf = {
  approval: 'approvals',
  draft: 'drafts',
  standing: 'standing_approvals',
  product: 'products',
  lead: 'leads',
  sequence: 'sequences',
  revision: 'revisions',
  run: 'runs',
  venue: 'venues',
  session: 'browser_sessions',
  thread: 'mail_threads',
} as const;

/** The records that the mockups show, where the sample world is there: always the same ones. */
const sampleRecordOf: Readonly<Record<Exclude<keyof typeof recordOf, 'venue'>, string>> = {
  approval: sampleIds.approvals.linkedin_post,
  draft: sampleIds.drafts.linkedin_post,
  standing: sampleIds.standing.hopsesh_bluesky,
  product: 'mrfix',
  lead: sampleIds.leads.vindfang,
  sequence: sampleIds.sequences.nordic,
  revision: sampleIds.revisions.move_effort,
  run: sampleIds.runs.answers_moved,
  session: sampleIds.sessions.console_read,
  thread: sampleIds.mailThreads.vindfang,
};

/** Full sample addresses for screens that need a specific seeded product, record, or metric. */
const sampleAddressOf: Readonly<Record<string, string>> = {
  ProductStores: '/p/pad/stores',
  ProductAssets: '/p/pad/assets',
  ProductOpenSource: '/p/hopsesh/oss',
  AgentReadiness: '/p/hopsesh/answers/readiness',
  AnswerPrompt: `/p/mrfix/answers/prompts/${sampleIds.prompts.shortlist}`,
  NumberLineage: '/numbers/lineage?metric=search.clicks&product=mrfix',
  Brief: `/briefs/${sampleIds.drafts.show_hn_brief}`,
  PhonePostByHand: `/briefs/${sampleIds.drafts.ipad_answer}`,
};

async function withRecord(platform: Platform, address: string, withSample: boolean): Promise<string> {
  let filled = address;
  for (const [whole, param = ''] of address.matchAll(/\[(\w+)\]/g)) {
    if (withSample && Object.hasOwn(sampleRecordOf, param)) {
      filled = filled.replace(whole, sampleRecordOf[param as keyof typeof sampleRecordOf]);
      continue;
    }
    const table = Object.entries(recordOf).find(([name]) => name === param)?.[1];
    if (table === undefined) throw new Error(`Which record is [${param}]? Say the address with --at`);
    const row = await platform.app.owner.transaction(
      { kind: 'job', app: 'app' },
      async (trx) => {
        if (table === 'products') {
          const found = await trx
            .selectFrom('products')
            .select('key')
            .where('org_id', '=', codonic.id)
            .orderBy('created_at')
            .executeTakeFirst();
          return found?.key;
        }
        if (table === 'venues' && withSample) {
          // The place of the mockup. The rulebook is the platform's own, so its ids are not those of the sample.
          const found = await trx
            .selectFrom('venues')
            .select('id')
            .where('name', '=', 'Hacker News')
            .executeTakeFirst();
          return found?.id;
        }
        const found = await trx
          .selectFrom(table as 'approvals')
          .select('id')
          .where((where) => where.or([where('org_id', '=', codonic.id), where('org_id', 'is', null)]))
          .orderBy('created_at')
          .orderBy('id')
          .executeTakeFirst();
        return found?.id;
      },
      { readOnly: true },
    );
    if (row === undefined) throw new Error(`The sample world has no row in ${table}. Fill it, or say --at`);
    filled = filled.replace(whole, row);
  }
  return filled;
}

/** Pictures and moving parts stand still, and the letters are there. */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}
const picture = (page: Page, file: string) =>
  page.screenshot({ path: file, animations: 'disabled', caret: 'hide' });

async function takeMockup(browser: Browser, name: string, mockup: Mockup): Promise<number> {
  const context = await browser.newContext({
    viewport: { width: mockup.width, height: mockup.height ?? 900 },
  });
  await context.route('**/*', async (route) => {
    const { pathname } = new URL(route.request().url());
    const font = join(fonts, pathname.replace('/fonts/', ''));
    if (pathname === '/') await route.fulfill({ path: mockup.file, contentType: 'text/html; charset=utf-8' });
    else if (pathname.startsWith('/fonts/') && existsSync(font)) await route.fulfill({ path: font });
    else await route.fulfill({ status: 404 });
  });
  const page = await context.newPage();
  await page.goto('https://mockup.superseo.example/');
  await settle(page);
  const height = mockup.height ?? (await page.evaluate(() => document.documentElement.scrollHeight));
  await page.setViewportSize({ width: mockup.width, height });
  await picture(page, join(folder, `${name}.mockup.png`));
  await context.close();
  return height;
}

async function sideBySide(browser: Browser, name: string, width: number, height: number): Promise<void> {
  const image = (kind: string) =>
    `<img src="data:image/png;base64,${readFileSync(join(folder, `${name}.${kind}.png`)).toString('base64')}">`;
  const page = await browser.newPage({ viewport: { width: 2 * width + 24, height } });
  await page.setContent(
    `<style>body{margin:0;display:flex;gap:24px;background:#c0c}img{display:block}</style>${image('mockup')}${image('app')}`,
  );
  await picture(page, join(folder, `${name}.both.png`));
  await page.close();
}

const nobody = 'nobody';

/**
 * Whose session the picture is of. The admin app is opened by the platform's own staff, the main app by members, and
 * a page before a session by nobody.
 */
function visitorOf({ name, app, before }: Target): Someone | null {
  if (values.as === nobody || (before && values.as === undefined)) return null;
  const theirs: Readonly<Record<string, Someone>> = app === 'admin' ? staff : people;
  const as = values.as ?? (app === 'admin' ? 'owner' : 'dana');
  const found = Object.hasOwn(theirs, as) ? theirs[as] : undefined;
  if (found === undefined)
    throw new Error(`${name} is opened by ${[...Object.keys(theirs), nobody].join(', ')}, and not by ${as}`);
  return found;
}

const fillOf = ({ name, app }: Target): string => at(`../../../${app}/e2e/shots/${name}.ts`);

/**
 * The records of one screen, where its folder has a file for it: `e2e/shots/<Name>.ts`. It makes products and work
 * of its own, so it is for the organizations as they begin, and not for the sample world.
 */
async function fillFor(target: Target, platform: Platform, withSample: boolean): Promise<void> {
  const file = fillOf(target);
  if (withSample || !existsSync(file)) return;
  const { default: fill } = (await import(file)) as { default: Fill };
  await fill(platform);
}

if (values.app !== undefined && values.app !== 'app' && values.app !== 'admin')
  throw new Error('--app is app or admin');
if (values.at !== undefined && positionals.length > 1) throw new Error('--at is the address of one screen');
if (process.env.WITH_LOCK_HELD === undefined)
  throw new Error('Call it as: bash scripts/screen-shot.sh <Name>');

const targets = positionals.map((name) => {
  const target = find(name);
  return { ...target, someone: visitorOf(target) };
});
/** A screen with a file of its own in e2e/shots is drawn over that, until `--sample` says otherwise. */
const isOverSample = (target: Target) => values.sample || !existsSync(fillOf(target));
mkdirSync(folder, { recursive: true });
/** The four screens whose night is drawn have a mockup of it. The others are drawn by the same rule. */
const mockupOf = ({ name }: Target) => (values.night ? `${name}Night` : name);
const mockups = JSON.parse(
  execFileSync(
    'python3',
    [at('../../../../scripts/mockup-shots.py'), join(folder, 'pages'), ...targets.map(mockupOf)],
    { encoding: 'utf8' },
  ),
) as Record<string, Mockup>;
const apps = [...new Set(targets.map(({ app }) => app))];
prepareServices();
prepareBuilds(apps);
let failed = 0;
const log: string[] = [];
/** The pictures over the sample world, or those over the organizations as they begin, on a platform of their own. */
async function takeAll(theirs: typeof targets, sample: boolean): Promise<void> {
  if (theirs.length === 0) return;
  const platform = await startPlatform({ builds: [...new Set(theirs.map(({ app }) => app))], sample });
  try {
    const browser = await chromium.launch(browserOptions(platform.edge));
    try {
      for (const target of theirs) {
        const mockup = mockups[mockupOf(target)];
        if (mockup === undefined) throw new Error(`No mockup of ${target.name}`);
        const height = await takeMockup(browser, target.name, mockup);
        const problems = createProblems();
        const visitors = createVisitors({ browser, platform, problems });
        try {
          await fillFor(target, platform, sample);
          const preset = sample ? sampleAddressOf[target.name] : undefined;
          const page = await visitors.open(target.someone, {
            app: target.app,
            at: values.at ?? preset ?? (await withRecord(platform, target.address, sample)),
            phone: target.phone,
            size: { width: mockup.width, height },
            theme: values.night ? 'night' : 'day',
          });
          await settle(page);
          await page.setViewportSize({ width: mockup.width, height });
          await picture(page, join(folder, `${target.name}.app.png`));
          await page.context().close();
          await sideBySide(browser, target.name, mockup.width, height);
          process.stdout.write(`${join(folder, `${target.name}.both.png`)}  ${mockup.width} x ${height}\n`);
        } catch (error) {
          failed += 1;
          process.stdout.write(`${target.name}: ${error instanceof Error ? error.message : String(error)}\n`);
        }
        for (const problem of problems.heard) process.stdout.write(`${target.name}: ${problem}\n`);
        failed += problems.heard.length;
      }
    } finally {
      await browser.close();
    }
    log.push(...platform.log);
  } finally {
    await platform.close();
  }
}
for (const target of targets.filter((one) => !isOverSample(one))) {
  await takeAll([target], false);
}
await takeAll(targets.filter(isOverSample), true);
writeFileSync(join(folder, 'platform.log'), log.join(''));
process.exitCode = failed === 0 ? 0 : 1;
