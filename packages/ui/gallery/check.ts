/**
 * `pnpm --filter @superseo/ui gallery:check [folder]`: opens the gallery in Chromium by day and by night, on a
 * wide window, on one of middle width and on a phone, from left to right and the other way, with motion and
 * without, opens each overlay, and lets axe look at all of it. With a folder it puts a picture of each there. It
 * fails for anything that axe finds, for an error of the page and for a page that is wider than its window.
 *
 * It also fails for what axe does not measure (17 sections 3, 7 and 9): a ring of focus that does not stand out
 * from its ground three to one, a control on a phone that is smaller than 44 by 44 points, a diagram that is still
 * cut after "All of it", one that is cut and does not say so, and words that go on under the edge of a card.
 */
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { chromium, type Page } from '@playwright/test';
import { serveGallery } from './server.ts';

const folder = process.argv[2];
const views = [
  { name: 'day-wide', query: 'scheme=day', width: 1440, height: 900 },
  { name: 'night-wide', query: 'scheme=night', width: 1440, height: 900 },
  { name: 'day-phone', query: 'scheme=day', width: 390, height: 844 },
  { name: 'night-phone', query: 'scheme=night', width: 390, height: 844 },
  { name: 'day-wide-rtl', query: 'scheme=day&dir=rtl', width: 1440, height: 900 },
  { name: 'day-middle', query: 'scheme=day', width: 900, height: 1100 },
  { name: 'night-middle', query: 'scheme=night', width: 900, height: 1100 },
  { name: 'day-wide-motion', query: 'scheme=day', width: 1440, height: 900, moves: true },
] as const;
const overlays = [
  'Show a dialog',
  'Show a question',
  'Show a drawer',
  'Show a card',
  'Show a menu',
  'Show a sheet',
];

const wrong: string[] = [];

/** Every control that can be seen, whose ring of focus is too like the ground it is drawn on. */
const faintRings = (page: Page) =>
  page.evaluate(() => {
    type Rgba = readonly [number, number, number, number];
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const read = (color: string): Rgba => {
      if (canvas === null) throw new Error('No canvas');
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      const [red = 0, green = 0, blue = 0, alpha = 0] = canvas.getImageData(0, 0, 1, 1).data;
      return [red, green, blue, alpha / 255];
    };
    const over = ([red, green, blue, alpha]: Rgba, under: Rgba): Rgba => [
      red * alpha + under[0] * (1 - alpha),
      green * alpha + under[1] * (1 - alpha),
      blue * alpha + under[2] * (1 - alpha),
      1,
    ];
    const groundOf = (element: Element | null): Rgba => {
      if (element === null) return [255, 255, 255, 1];
      const own = read(getComputedStyle(element).backgroundColor);
      return own[3] === 1 ? own : over(own, groundOf(element.parentElement));
    };
    const light = ([red, green, blue]: Rgba) => {
      const [r = 0, g = 0, b = 0] = [red, green, blue].map((part) =>
        part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const faint: string[] = [];
    const reached = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';
    for (const element of document.querySelectorAll<HTMLElement>(reached)) {
      if (element.matches(':disabled') || element.closest('[inert]') || !element.checkVisibility()) continue;
      element.focus({ preventScroll: true });
      if (document.activeElement !== element) continue;
      // The ring of a field is round its box, and that of a choice round what is drawn for it.
      let ringed: Element | null = element;
      while (ringed !== null && getComputedStyle(ringed).outlineStyle === 'none')
        ringed = ringed.parentElement;
      const said = element.outerHTML.slice(0, 160);
      if (ringed === null) {
        faint.push(`no ring at all: ${said}`);
        continue;
      }
      const { outlineColor, outlineOffset } = getComputedStyle(ringed);
      const ground = groundOf(Number.parseFloat(outlineOffset) < 0 ? ringed : ringed.parentElement);
      const [high = 0, low = 0] = [light(over(read(outlineColor), ground)), light(ground)].sort(
        (a, b) => b - a,
      );
      const ratio = (high + 0.05) / (low + 0.05);
      if (ratio < 3) faint.push(`${ratio.toFixed(2)} to 1: ${said}`);
    }
    (document.activeElement as HTMLElement | null)?.blur();
    return faint;
  });

/** Every control that a finger can miss. A link in running text is as high as its line, and nothing else is. */
const smallControls = (page: Page) =>
  page.evaluate(() => {
    const least = 44;
    const all = [
      ...document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [role=button]'),
    ]
      .filter((one) => one.checkVisibility() && !one.closest('[inert], [aria-hidden=true]'))
      // A box or a dot to tick is pressed by its whole label.
      .map((one) => (one.matches('input') ? (one.closest('label') ?? one) : one))
      .map((one) => ({ one, box: one.getBoundingClientRect() }));
    return all
      .filter(({ one, box }) => {
        if (box.width >= least - 0.5 && box.height >= least - 0.5) return false;
        if (one.matches('a') && getComputedStyle(one).display === 'inline') return false;
        // Two things of a drawing can be nearer than that to each other. Their buttons then meet between them, so
        // that a press goes to the nearer one. A small one that meets none is too small.
        if (!one.matches('[data-target]')) return true;
        return !all.some(
          (other) =>
            other.one !== one &&
            other.one.matches('[data-target]') &&
            other.box.left <= box.right + 1 &&
            box.left <= other.box.right + 1 &&
            other.box.top <= box.bottom + 1 &&
            box.top <= other.box.bottom + 1,
        );
      })
      .map(
        ({ one, box }) =>
          `${Math.round(box.width)} by ${Math.round(box.height)}: ${one.outerHTML.slice(0, 160)}`,
      );
  });

/** Words that go on under the edge of what they stand in. A page that is too wide shows, and these do not. */
const cutWords = (page: Page) =>
  page.evaluate(() => {
    const cut: string[] = [];
    const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = words.nextNode(); node !== null; node = words.nextNode()) {
      const own = node.parentElement;
      if (own === null || node.textContent?.trim() === '' || !own.checkVisibility()) continue;
      // A diagram that is wider than its window is looked at by itself.
      if (own.closest('svg, input, textarea, [aria-hidden=true], [data-stage]')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const { left, right, width } = range.getBoundingClientRect();
      if (width === 0) continue;
      for (let around: Element | null = own; around !== null; around = around.parentElement) {
        const { overflowX, textOverflow } = getComputedStyle(around);
        // What scrolls shows the rest, and three dots say that there is more. So does a clip of one point, which is
        // for whoever listens.
        if (['auto', 'scroll'].includes(overflowX) || textOverflow === 'ellipsis') break;
        const edge = around.getBoundingClientRect();
        if (overflowX === 'visible') continue;
        if (edge.width > 1 && (right > edge.right + 1 || left < edge.left - 1))
          cut.push(node.textContent?.slice(0, 80) ?? '');
        break;
      }
    }
    return cut;
  });

/** The diagrams that are wider than their window. */
async function cutDiagrams(page: Page) {
  const { found, cut } = await page.evaluate(() => {
    const all = [...document.querySelectorAll('[data-stage]')].map((room) => ({
      name: room.querySelector('[role=img]')?.getAttribute('aria-label') ?? '',
      cut: room.scrollWidth > room.clientWidth + 1,
      says: room.parentElement?.querySelector('[data-testid=diagram-goes-on]') != null,
    }));
    return { found: all.length, cut: all.filter((one) => one.cut) };
  });
  if (found === 0) throw new Error('No diagram was found, so nothing was looked at');
  return cut;
}

async function look(page: Page, name: string) {
  // What comes in with a movement is looked at when it has come.
  await page.evaluate(async () => {
    const ends = document
      .getAnimations()
      .filter((one) => one.effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY);
    await Promise.allSettled(ends.map((one) => one.finished));
  });
  const { violations } = await new AxeBuilder({ page }).analyze();
  for (const { id, help, nodes } of violations) {
    wrong.push(`${name}: ${id} (${help}), ${nodes.length} times:`);
    for (const node of nodes.slice(0, 4))
      wrong.push(`    ${node.html.slice(0, 220)}\n      ${node.any[0]?.message ?? ''}`);
  }
  for (const ring of await faintRings(page)) wrong.push(`${name}: a ring of focus is faint, ${ring}`);
  for (const words of await cutWords(page)) wrong.push(`${name}: words are cut at an edge: ${words}`);
  if (page.viewportSize()?.width === 390)
    for (const control of await smallControls(page))
      wrong.push(`${name}: too small for a finger, ${control}`);
  if (folder !== undefined) await page.screenshot({ path: join(folder, `${name}.png`), fullPage: true });
}

const gallery = await serveGallery(0);
const browser = await chromium.launch();
try {
  for (const { name, query, width, height, ...more } of views) {
    const context = await browser.newContext({
      viewport: { width, height },
      reducedMotion: 'moves' in more ? 'no-preference' : 'reduce',
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => wrong.push(`${name}: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') wrong.push(`${name}: ${message.text()}`);
    });
    await page.goto(`${gallery.address}?${query}`);
    await page
      .getByRole('heading', { level: 1, name: 'Every piece of the kit' })
      .waitFor({ timeout: 60_000 });
    await page.evaluate(() => document.fonts.ready);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    if (wide > width) {
      const outer = await page.evaluate((edge) => {
        const over = [...document.querySelectorAll('*')].filter(
          (one) => one.getBoundingClientRect().right > edge + 1,
        );
        return over.slice(-3).map((one) => one.outerHTML.slice(0, 200));
      }, width);
      wrong.push(
        `${name}: the page is ${wide} wide in a window of ${width}`,
        ...outer.map((html) => `    ${html}`),
      );
    }
    await look(page, name);
    for (const { name: diagram, says } of await cutDiagrams(page))
      if (!says) wrong.push(`${name}: a diagram goes on and does not say so: ${diagram}`);
    for (const button of await page.getByRole('button', { name: 'All of it', exact: true }).all())
      if (await button.isEnabled()) await button.click();
    for (const { name: diagram } of await cutDiagrams(page))
      wrong.push(`${name}: a diagram is cut after "All of it": ${diagram}`);

    await page.goto(`${gallery.address}?${query}&part=Agent+bar+over+a+dialog`);
    // By the keys, as after a press of the pointer a browser draws no ring on what is given the focus.
    await page.getByRole('button', { name: 'Show a dialog under an agent' }).press('Enter');
    await look(page, `${name}-dialog-under-an-agent`);
    const [ends, saves] = ['End it', 'Save the name'].map((label) =>
      page.getByRole('button', { name: label }),
    );
    await saves?.focus();
    await page.keyboard.press('Tab');
    if (!(await ends?.evaluate((node) => node === document.activeElement)))
      wrong.push(`${name}: Tab does not go from a dialog to the bar of an agent`);

    await page.goto(`${gallery.address}?${query}&part=Overlays`);
    for (const label of overlays) {
      const button = page.getByRole('button', { name: label, exact: true });
      await button.press('Enter');
      await page.locator('[data-scrim]').waitFor();
      await look(page, `${name}-${label.replaceAll(' ', '-').toLowerCase()}`);
      await page.keyboard.press('Escape');
      await page.locator('[data-scrim]').waitFor({ state: 'detached' });
      if (!(await button.evaluate((node) => node === document.activeElement))) {
        wrong.push(`${name}: after "${label}" the focus is not back on its button`);
      }
    }
    await context.close();
  }
} finally {
  await browser.close();
  await gallery.close();
}

if (wrong.length > 0) {
  console.error(wrong.join('\n'));
  process.exitCode = 1;
} else {
  console.log(
    `${views.length} views of the gallery and ${overlays.length} overlays in each: nothing is wrong`,
  );
}
