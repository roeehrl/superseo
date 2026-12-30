/**
 * Captures compact baseline thumbnails of every built screen (main Simple, main Power, admin)
 * and the three notifier emails (EmailStop, EmailNeedsYou, EmailDigest) from the sample seed.
 * Chapter 26 section 14. Invoked through scripts/check-pictures.sh (holds the heavy lock).
 */
import { cpSync, existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { type Browser, type BrowserContext, chromium, type Page } from '@playwright/test';
import { fixedId } from '../../../../packages/testing/src/ids.ts';
import { codonic, people, staff } from '../../../../packages/testing/src/world/index.ts';
import { sampleIds } from '../../../../packages/testing/src/world/sample/index.ts';
import { sessionCookie } from '../../../../services/api/src/server/security.ts';
import { collectDigest } from '../../../../services/worker/src/notifier/digest.ts';
import { digestLetter } from '../../../../services/worker/src/notifier/mail/digest.ts';
import { letterHtml } from '../../../../services/worker/src/notifier/mail/letter.ts';
import { noticeLetter } from '../../../../services/worker/src/notifier/mail/notice.ts';
import { ruleOf } from '../../../../services/worker/src/notifier/nudge.ts';
import { listPeople, settingsOf } from '../../../../services/worker/src/notifier/people.ts';
import { find } from '../../../../services/worker/src/notifier/rows.ts';
import { readThing } from '../../../../services/worker/src/notifier/things.ts';
import { adminScreens } from '../../../admin/src/gui/screens.ts';
import { screens } from '../../src/gui/screens.ts';
import { apiOf, origins } from './addresses.ts';
import { browserOptions } from './browser.ts';
import { prepareBuilds, prepareServices } from './build.ts';
import { type Platform, startPlatform } from './platform.ts';
import { comparePngs, decodePng, downsample, encodePng } from './png.ts';
import { createProblems } from './problems.ts';

const at = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const baselineDir = at('../pictures');
const stagingDir = at('../../dist/pictures-staging');
const currentDir = at('../../dist/pictures-current');

const { values } = parseArgs({
  options: {
    update: { type: 'boolean', default: false },
  },
});

if (process.env.WITH_LOCK_HELD === undefined) {
  throw new Error('Call it as: bash scripts/check-pictures.sh [--update]');
}

const outDir = values.update ? stagingDir : currentDir;
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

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

interface ManifestEntry {
  readonly file: string;
  readonly width: number;
  readonly height: number;
}

const manifest: ManifestEntry[] = [];
const errors: string[] = [];

async function resolveAddress(platform: Platform, name: string, address: string): Promise<string> {
  const preset = sampleAddressOf[name];
  if (preset !== undefined) return preset;
  let filled = address;
  for (const [whole, param = ''] of address.matchAll(/\[(\w+)\]/g)) {
    if (Object.hasOwn(sampleRecordOf, param)) {
      filled = filled.replace(whole, sampleRecordOf[param as keyof typeof sampleRecordOf]);
      continue;
    }
    const table = Object.entries(recordOf).find(([key]) => key === param)?.[1];
    if (table === undefined) throw new Error(`Unknown path param [${param}] on ${name}`);
    const row = await platform.app.owner.transaction(
      { kind: 'job', app: 'app' },
      async (trx) => {
        if (table === 'products') {
          return (
            await trx
              .selectFrom('products')
              .select('key')
              .where('org_id', '=', codonic.id)
              .orderBy('created_at')
              .executeTakeFirst()
          )?.key;
        }
        if (table === 'venues') {
          return (
            await trx.selectFrom('venues').select('id').where('name', '=', 'Hacker News').executeTakeFirst()
          )?.id;
        }
        return (
          await trx
            .selectFrom(table as 'approvals')
            .select('id')
            .where((where) => where.or([where('org_id', '=', codonic.id), where('org_id', 'is', null)]))
            .orderBy('created_at')
            .orderBy('id')
            .executeTakeFirst()
        )?.id;
      },
      { readOnly: true },
    );
    if (row === undefined) throw new Error(`No seeded row in ${table} for ${name}`);
    filled = filled.replace(whole, row);
  }
  return filled;
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout: 2_500 }).catch(() => {});
  await page
    .waitForFunction(() => document.querySelectorAll('[aria-busy="true"]').length === 0, undefined, {
      timeout: 15_000,
    })
    .catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 1_500 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

function saveThumbnail(relFile: string, shot: Buffer, factor: number): void {
  const thumb = downsample(decodePng(shot), factor);
  const fullPath = join(outDir, relFile);
  mkdirSync(dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, encodePng(thumb));
  manifest.push({ file: relFile, width: thumb.width, height: thumb.height });
}

async function setDanaMode(platform: Platform, mode: 'simple' | 'power'): Promise<void> {
  await platform.app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    await trx
      .updateTable('gui_prefs')
      .set({ mode })
      .where('identity_id', '=', people.dana.identityId)
      .where('app', '=', 'app')
      .execute();
  });
}

async function captureEmails(browser: Browser, platform: Platform): Promise<void> {
  const now = platform.app.clock.now();
  const rendered = await platform.app.owner.transaction(
    { kind: 'job', app: 'app', orgId: codonic.id },
    async (trx) => {
      const person = (await listPeople(trx)).find(
        ({ identity_id }) => identity_id === people.dana.identityId,
      );
      if (person === undefined) throw new Error('Dana missing from Codonic sample');
      const settings = await settingsOf(trx, codonic.id, person);
      const writing = { trx, now, appOrigin: origins.app, person, settings };

      const noticeHtml = async (key: string) => {
        const notice = await find(trx, 'notifications', fixedId('notification', key));
        if (notice === undefined) throw new Error(`Sample notice missing: ${key}`);
        const rule = await ruleOf(trx, notice.event);
        const thing = await readThing(trx, notice);
        if (rule === undefined || thing === null) throw new Error(`Cannot render sample notice: ${key}`);
        return letterHtml(await noticeLetter(writing, [{ notice, rule, thing, step: 'nudge' }]));
      };

      const { facts } = await collectDigest(trx, {
        orgId: codonic.id,
        person,
        settings,
        now,
        at: now,
        isReview: false,
      });
      return {
        EmailStop: await noticeHtml('mastodon_paused'),
        EmailNeedsYou: await noticeHtml('linkedin_post'),
        EmailDigest: letterHtml(
          digestLetter({ facts, settings, email: person.email, at: now, appOrigin: origins.app }),
        ),
      };
    },
    { readOnly: true },
  );

  const context = await browser.newContext({
    viewport: { width: 680, height: 900 },
    colorScheme: 'light',
    locale: 'en-GB',
    timezoneId: 'UTC',
  });
  let previewHtml = '';
  const previewUrl = `${origins.app}/__email_preview.html`;
  await context.route(previewUrl, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: previewHtml }),
  );
  const page = await context.newPage();
  for (const [name, html] of Object.entries(rendered)) {
    previewHtml = html.replace('</head>', '<link rel="stylesheet" href="/fonts/fonts.css"></head>');
    await page.goto(previewUrl, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const shot = await page.screenshot({ animations: 'disabled', caret: 'hide' });
    saveThumbnail(`emails/${name}.png`, shot, 2);
  }
  await context.close();
}

async function openContext(
  browser: Browser,
  platform: Platform,
  options: {
    readonly app: 'app' | 'admin';
    readonly phone: boolean;
    readonly signedIn: boolean;
    readonly problems: ReturnType<typeof createProblems>;
  },
): Promise<BrowserContext> {
  const viewport = options.phone ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  const context = await browser.newContext({
    baseURL: origins[options.app],
    viewport,
    hasTouch: options.phone,
    colorScheme: 'light',
    locale: 'en-GB',
    timezoneId: 'UTC',
  });
  await options.problems.watch(context);
  await context.clock.setFixedTime(platform.app.clock.now());
  if (options.signedIn) {
    const someone = options.app === 'admin' ? staff.owner : people.dana;
    const token = await platform.session(someone, { app: options.app, phone: options.phone });
    if (options.phone) {
      await context.route(`${apiOf.app}/**`, (route) =>
        route.continue({ headers: { ...route.request().headers(), authorization: `Bearer ${token}` } }),
      );
    } else {
      await context.addCookies([
        {
          name: sessionCookie(options.app === 'app' ? 'main' : 'admin'),
          value: token,
          url: apiOf[options.app],
          httpOnly: true,
          secure: true,
          sameSite: 'Lax',
        },
      ]);
    }
  }
  return context;
}

async function runPool<T>(
  items: readonly T[],
  size: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    for (;;) {
      const idx = next;
      next += 1;
      if (idx >= items.length) return;
      await work(items[idx] as T);
    }
  });
  await Promise.all(workers);
}

interface CaptureTarget {
  readonly group: string;
  readonly name: string;
  readonly url: string;
  readonly phone: boolean;
}

async function captureBatch(
  platform: Platform,
  context: BrowserContext,
  targets: readonly CaptureTarget[],
): Promise<void> {
  await runPool(targets, 2, async (target) => {
    const page = await context.newPage();
    try {
      await page.goto(target.url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await settle(page);
      if (target.group === 'admin' && target.name === 'AdminOperations') {
        await platform.settle();
        const waitingText = await page.getByTestId('figure-waiting').textContent();
        if (waitingText !== null && !waitingText.includes('No job is due and waiting')) {
          await page.getByTestId('refresh').click();
          await page.mouse.move(0, 0);
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await settle(page);
        }
      }
      const shot = await page.screenshot({ animations: 'disabled', caret: 'hide' });
      saveThumbnail(`${target.group}/${target.name}.png`, shot, 4);
    } catch (error) {
      errors.push(
        `${target.group}/${target.name}: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      await page.close();
    }
  });
}

prepareServices();
prepareBuilds(['app', 'admin']);

const platform = await startPlatform({ builds: ['app', 'admin'], sample: true });
try {
  const browser = await chromium.launch(browserOptions(platform.edge));
  try {
    await captureEmails(browser, platform);

    const mainTargets: CaptureTarget[] = [];
    for (const screen of screens) {
      mainTargets.push({
        group: '',
        name: screen.name,
        url: await resolveAddress(platform, screen.name, screen.address),
        phone: screen.shell === 'phone',
      });
    }
    const desktopTargets = (group: string): CaptureTarget[] =>
      mainTargets.filter((t) => !t.phone).map((t) => ({ ...t, group }));
    const phoneTargets = (group: string): CaptureTarget[] =>
      mainTargets.filter((t) => t.phone).map((t) => ({ ...t, group }));

    const adminTargets: CaptureTarget[] = [];
    for (const screen of adminScreens) {
      if (screen.name === 'SignIn') continue;
      adminTargets.push({
        group: 'admin',
        name: screen.name,
        url: await resolveAddress(platform, screen.name, screen.path),
        phone: false,
      });
    }

    // 1. Main Simple mode (+ SignIn)
    await setDanaMode(platform, 'simple');
    {
      const problems = createProblems();
      const anon = await openContext(browser, platform, {
        app: 'app',
        phone: false,
        signedIn: false,
        problems,
      });
      await captureBatch(platform, anon, [
        { group: 'main-simple', name: 'SignIn', url: '/sign-in', phone: false },
      ]);
      await anon.close();

      const desktop = await openContext(browser, platform, {
        app: 'app',
        phone: false,
        signedIn: true,
        problems,
      });
      await captureBatch(platform, desktop, desktopTargets('main-simple'));
      await desktop.close();

      const phone = await openContext(browser, platform, {
        app: 'app',
        phone: true,
        signedIn: true,
        problems,
      });
      await captureBatch(platform, phone, phoneTargets('main-simple'));
      await phone.close();
      for (const heard of problems.heard) errors.push(`main-simple: ${heard}`);
    }

    // 2. Main Power mode
    await setDanaMode(platform, 'power');
    {
      const problems = createProblems();
      const desktop = await openContext(browser, platform, {
        app: 'app',
        phone: false,
        signedIn: true,
        problems,
      });
      await captureBatch(platform, desktop, desktopTargets('main-power'));
      await desktop.close();

      const phone = await openContext(browser, platform, {
        app: 'app',
        phone: true,
        signedIn: true,
        problems,
      });
      await captureBatch(platform, phone, phoneTargets('main-power'));
      await phone.close();
      for (const heard of problems.heard) errors.push(`main-power: ${heard}`);
    }

    // 3. Admin (+ AdminSignIn)
    await platform.settle();
    {
      const problems = createProblems();
      const anon = await openContext(browser, platform, {
        app: 'admin',
        phone: false,
        signedIn: false,
        problems,
      });
      await captureBatch(platform, anon, [
        { group: 'admin', name: 'AdminSignIn', url: '/sign-in', phone: false },
      ]);
      await anon.close();

      const desktop = await openContext(browser, platform, {
        app: 'admin',
        phone: false,
        signedIn: true,
        problems,
      });
      await captureBatch(
        platform,
        desktop,
        adminTargets.filter((t) => t.name !== 'AdminOperations'),
      );
      await platform.settle();
      await captureBatch(
        platform,
        desktop,
        adminTargets.filter((t) => t.name === 'AdminOperations'),
      );
      await desktop.close();
      for (const heard of problems.heard) errors.push(`admin: ${heard}`);
    }
  } finally {
    await browser.close();
  }
} finally {
  await platform.close();
}

manifest.sort((a, b) => a.file.localeCompare(b.file));
writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify({ entries: manifest }, null, 2)}\n`);
if (errors.length > 0) {
  process.stderr.write(`${errors.join('\n')}\n`);
  process.exitCode = 1;
} else if (values.update) {
  mkdirSync(baselineDir, { recursive: true });
  cpSync(join(stagingDir, 'manifest.json'), join(baselineDir, 'manifest.json'));
  const expected = new Set(manifest.map((entry) => entry.file));
  for (const existing of globSync('**/*.png', { cwd: baselineDir })) {
    if (!expected.has(existing)) rmSync(join(baselineDir, existing));
  }
  let updated = 0;
  for (const entry of manifest) {
    const staged = join(stagingDir, entry.file);
    const target = join(baselineDir, entry.file);
    if (
      !existsSync(target) ||
      !comparePngs(decodePng(readFileSync(target)), decodePng(readFileSync(staged))).ok
    ) {
      mkdirSync(dirname(target), { recursive: true });
      cpSync(staged, target);
      updated += 1;
    }
  }
  rmSync(stagingDir, { recursive: true, force: true });
  process.stdout.write(
    `pictures: checked ${manifest.length} thumbnails, updated ${updated} in ${baselineDir}\n`,
  );
} else {
  process.stdout.write(`pictures: wrote ${manifest.length} thumbnails to ${outDir}\n`);
}
