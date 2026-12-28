// @vitest-environment node
/** First-load web JS bundle gzipped size budget gate for apps/app/dist/web. */
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

/** Measured gzipped total of first-load <script src="..."> bundles from apps/app/dist/web/index.html. */
const BASELINE_GZIPPED_BYTES = 792_224;
const BUDGET_CEILING_BYTES = Math.ceil(BASELINE_GZIPPED_BYTES * 1.1);

const webDir = fileURLToPath(new URL('../dist/web', import.meta.url));
const indexPath = join(webDir, 'index.html');
const requireBundle = process.env.PARITY_BUILDS === '1' || process.env.REQUIRE_WEB_BUNDLE === '1';

function extractScriptSrcs(html: string): string[] {
  const srcs: string[] = [];
  for (const match of html.matchAll(/<script\b[^>]*\bsrc=(?:"([^"]+)"|'([^']+)')/gi)) {
    const raw = match[1] ?? match[2];
    if (raw === undefined || raw.length === 0) continue;
    // Ignore external script URLs; Expo single-page web export serves local hashed bundles.
    if (/^(?:https?:)?\/\//i.test(raw)) continue;
    srcs.push(raw);
  }
  return [...new Set(srcs)];
}

function resolveAssetPath(rootDir: string, src: string): string {
  const cleanSrc = src.split(/[?#]/, 1)[0] ?? '';
  const relativeSrc = cleanSrc.replace(/^\/+/, '');
  const resolved = resolve(rootDir, relativeSrc);
  const rel = relative(rootDir, resolved);
  if (rel === '..' || rel.startsWith('../') || isAbsolute(rel) || rel.length === 0) {
    throw new Error(`Script asset path escapes dist/web: ${src}`);
  }
  return resolved;
}

describe('web bundle size budget', () => {
  it('keeps first-load gzipped JavaScript within baseline + 10%', () => {
    if (!existsSync(indexPath)) {
      if (requireBundle) {
        expect(
          existsSync(indexPath),
          'apps/app/dist/web/index.html is missing; run `bash scripts/dev-web.sh app --export` first',
        ).toBe(true);
      }
      process.stdout.write(
        'bundle-budget: apps/app/dist/web/index.html is absent; skipping measurement (set PARITY_BUILDS=1 or REQUIRE_WEB_BUNDLE=1 to require it)\n',
      );
      return;
    }

    const html = readFileSync(indexPath, 'utf8');
    const srcs = extractScriptSrcs(html);
    expect(srcs.length, 'expected at least one first-load <script src="..."> in index.html').toBeGreaterThan(
      0,
    );

    const measured = srcs.map((src) => {
      const assetPath = resolveAssetPath(webDir, src);
      expect(existsSync(assetPath), `missing script asset referenced by index.html: ${src}`).toBe(true);
      const raw = readFileSync(assetPath);
      const gzipped = gzipSync(raw).length;
      return { src, raw: raw.length, gzipped };
    });

    const totalRaw = measured.reduce((sum, entry) => sum + entry.raw, 0);
    const totalGzipped = measured.reduce((sum, entry) => sum + entry.gzipped, 0);

    for (const entry of measured) {
      process.stdout.write(
        `bundle-budget: ${entry.src} — raw ${entry.raw} bytes, gzipped ${entry.gzipped} bytes\n`,
      );
    }
    process.stdout.write(
      `bundle-budget: total first-load JS — raw ${totalRaw} bytes, gzipped ${totalGzipped} bytes (baseline ${BASELINE_GZIPPED_BYTES}, ceiling ${BUDGET_CEILING_BYTES})\n`,
    );

    expect(
      totalGzipped,
      `First-load web JS gzipped size (${totalGzipped} bytes) exceeds budget ceiling (${BUDGET_CEILING_BYTES} bytes = baseline ${BASELINE_GZIPPED_BYTES} + 10%)`,
    ).toBeLessThanOrEqual(BUDGET_CEILING_BYTES);
  });
});
