// @vitest-environment node
/** Verifies committed screen and notifier email baseline pictures (and compares fresh captures when requested). */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { adminScreens } from '../../admin/src/gui/screens.ts';
import { comparePngs, decodePng, encodePng, hasMultipleColors } from '../e2e/support/png.ts';
import { screens } from '../src/gui/screens.ts';

interface Manifest {
  readonly entries: readonly { readonly file: string; readonly width: number; readonly height: number }[];
}

const baselineDir = fileURLToPath(new URL('../e2e/pictures', import.meta.url));
const currentDir = fileURLToPath(new URL('../dist/pictures-current', import.meta.url));
const compareCurrent = process.env.COMPARE_CURRENT_PICTURES === '1';

const expectedFiles = [
  'emails/EmailDigest.png',
  'emails/EmailNeedsYou.png',
  'emails/EmailStop.png',
  'main-simple/SignIn.png',
  ...screens.map((screen) => `main-simple/${screen.name}.png`),
  ...screens.map((screen) => `main-power/${screen.name}.png`),
  'admin/AdminSignIn.png',
  ...adminScreens.filter((screen) => screen.name !== 'SignIn').map((screen) => `admin/${screen.name}.png`),
].sort();

describe('png block-diff helper', () => {
  it('accepts identical images and rejects shifted or recolored blocks', () => {
    const rgb = new Uint8Array(16 * 16 * 3);
    for (let y = 0; y < 16; y += 1) {
      for (let x = 0; x < 16; x += 1) {
        const idx = (y * 16 + x) * 3;
        rgb[idx] = 240;
        rgb[idx + 1] = 244;
        rgb[idx + 2] = 240;
      }
    }
    const base = { width: 16, height: 16, rgb };
    const decoded = decodePng(encodePng(base));
    expect(comparePngs(base, decoded).ok).toBe(true);

    const altered = new Uint8Array(rgb);
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const idx = (y * 16 + x) * 3;
        altered[idx] = 165;
        altered[idx + 1] = 31;
        altered[idx + 2] = 120;
      }
    }
    expect(comparePngs(base, { width: 16, height: 16, rgb: altered }).ok).toBe(false);
    expect(comparePngs(base, { width: 15, height: 16, rgb: new Uint8Array(15 * 16 * 3) }).ok).toBe(false);
  });
});

describe('committed screen and email pictures', () => {
  it('covers every email, main-simple, main-power, and admin screen with valid non-blank PNGs', () => {
    const manifestPath = join(baselineDir, 'manifest.json');
    expect(
      existsSync(manifestPath),
      `missing ${manifestPath}; run bash scripts/check-pictures.sh --update`,
    ).toBe(true);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
    const files = manifest.entries.map((entry) => entry.file).sort();
    expect(files).toEqual(expectedFiles);

    for (const entry of manifest.entries) {
      const fullPath = join(baselineDir, entry.file);
      expect(existsSync(fullPath), `missing committed PNG: ${entry.file}`).toBe(true);
      const image = decodePng(readFileSync(fullPath));
      expect(image.width, entry.file).toBe(entry.width);
      expect(image.height, entry.file).toBe(entry.height);
      expect(hasMultipleColors(image), `blank image: ${entry.file}`).toBe(true);
    }
  });

  it.skipIf(!compareCurrent)('matches fresh captures within font-hinting tolerance', () => {
    const manifest = JSON.parse(readFileSync(join(baselineDir, 'manifest.json'), 'utf8')) as Manifest;
    const diffs: string[] = [];
    for (const entry of manifest.entries) {
      const expectedPath = join(baselineDir, entry.file);
      const actualPath = join(currentDir, entry.file);
      if (!existsSync(actualPath)) {
        diffs.push(`${entry.file}: missing fresh capture`);
        continue;
      }
      const result = comparePngs(decodePng(readFileSync(expectedPath)), decodePng(readFileSync(actualPath)));
      if (!result.ok) diffs.push(`${entry.file}: ${result.reason}`);
    }
    expect(diffs).toEqual([]);
  });
});
