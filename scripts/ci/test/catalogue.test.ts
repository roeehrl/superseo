/** What SuperSEO sells, as billing/catalogue.yaml says it (D47): what the platform needs of the file to give a paid plan. */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_FILE, load, names, problems, unknown } from 'nimerpay-sdk/catalogue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { planKeySchema } from '../../../packages/api-contract/src/ops/main/billing.ts';
import { Plans } from '../../../packages/testing/src/plans.generated.ts';
import { root } from '../common.ts';

interface Plan {
  prices: { seller: string; tax?: string }[];
  grants: Record<string, unknown>[];
}
const manifest = load(`${root}${DEFAULT_FILE}`);
const plans = Object.entries(manifest.plans as Record<string, Plan>);
const both = (addresses: Record<string, string | string[]>) => ['sandbox', 'live'].map((of) => addresses[of]);

describe('the catalogue', () => {
  test('is one that NimerPay takes', () => {
    expect(problems(manifest)).toEqual([]);
    expect(unknown(manifest)).toEqual([]);
  });
  test('sells to organizations, so that who pays does not become who is written to', () => {
    expect(manifest.customers_are).toBe('organisations');
  });
  test('says of each price whether its tax is in it, as its seller charges it', () => {
    const wanted: Record<string, string> = { 'us-llc': 'added', 'il-dealer': 'included' };
    expect(plans.length).toBeGreaterThan(0);
    for (const [key, { prices }] of plans) {
      expect(prices.length, key).toBeGreaterThan(0);
      for (const { seller, tax } of prices) expect(tax, `${key}, ${seller}`).toBe(wanted[seller] ?? 'none');
    }
  });
  test('has a plan for each seller, or a test run cannot play it', () => {
    for (const seller of ['us-llc', 'il-dealer']) {
      expect(
        plans.some(([, { prices }]) => prices.some((price) => price.seller === seller)),
        seller,
      ).toBe(true);
    }
  });
  test('gives with each plan its own key, once and until it ends', () => {
    // A grant of each period would come anew with each payment, and what two plans give alike would outlive a change.
    for (const [key, { grants }] of plans) expect(grants, key).toEqual([{ kind: 'plan', plan: key }]);
  });
  test('names its plans as the admin app can save them, and none that the platform has for itself', () => {
    for (const [key] of plans) {
      expect(planKeySchema.safeParse(key).success, key).toBe(true);
      expect(['internal', 'default']).not.toContain(key);
    }
  });
  test('sends people back to Settings, and its events to where the platform takes them, in both systems', () => {
    for (const addresses of both(manifest.return_urls)) {
      expect(addresses).not.toHaveLength(0);
      for (const address of addresses ?? []) expect(new URL(address).pathname).toBe('/settings');
    }
    for (const address of both(manifest.webhooks.main.url)) {
      expect(address).toMatch(/^https:\/\/[^/]+\/hooks\/nimerpay$/);
    }
  });
  test('has the names that the tests use', () => {
    const committed = readFileSync(`${root}packages/testing/src/plans.generated.ts`, 'utf8');
    expect(committed).toBe(names(manifest, { source: DEFAULT_FILE }));
    expect(Object.values(Plans)).toEqual(plans.map(([key]) => key));
  });
});

describe('the address to cancel a purchase at', () => {
  const origins = ['APP', 'API', 'RUNNER', 'ADMIN', 'ADMIN_API'].map((name) => [
    `${name}_ORIGIN`,
    'https://a.example',
  ]);
  let folder = '';
  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), 'superseo-edge-'));
    writeFileSync(
      join(folder, 'caddy'),
      '#!/bin/sh\nif [ "$1" = adapt ]; then echo \'{"apps":{"http":{"servers":{}}}}\'; else echo started; fi\n',
      { mode: 0o755 },
    );
  });
  afterAll(() => rmSync(folder, { recursive: true, force: true }));
  /** What the script says that starts the edge, with a Caddy that only says that it was started. */
  const start = (address?: string): string => {
    const { stdout, stderr } = spawnSync('sh', ['infra/images/web/entry.sh', 'check'], {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...Object.fromEntries(origins),
        R2_ACCOUNT: 'a',
        PRIVATE_NETWORK: 'private_ranges',
        WEBPUSH_PUBLIC_KEY: 'invented',
        PATH: `${folder}:${process.env.PATH}`,
        ...(address === undefined ? {} : { CANCEL_URL: address }),
      },
    });
    return stdout + stderr;
  };

  test('may be left out while nothing is sold, and is any address over HTTPS', () => {
    for (const address of [undefined, '', 'https://pay.example/cancel/superseo?lang=he&a=%D7%91']) {
      expect(start(address)).toBe('started\n');
    }
  });
  test('is refused before the edge starts, where the page could not follow it or its answer would break', () => {
    for (const address of ['http://pay.example', 'javascript:alert', 'https://']) {
      expect(start(address)).toContain('begins with https://');
    }
    for (const mark of ['"', '`', '{', '}', '\\', ' ', '\n', '<']) {
      expect(start(`https://pay.example/${mark}`)).toContain('has a character that no address has');
    }
  });
});

describe('the release reported by the edge', () => {
  const origins = ['APP', 'API', 'RUNNER', 'ADMIN', 'ADMIN_API'].map((name) => [
    `${name}_ORIGIN`,
    'https://a.example',
  ]);
  let folder = '';
  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), 'superseo-edge-release-'));
    writeFileSync(
      join(folder, 'caddy'),
      '#!/bin/sh\nif [ "$1" = adapt ]; then echo \'{"apps":{"http":{"servers":{}}}}\'; else printf "%s\\n" "$RELEASE"; fi\n',
      { mode: 0o755 },
    );
  });
  afterAll(() => rmSync(folder, { recursive: true, force: true }));
  const start = (release?: string): string => {
    const { stdout, stderr } = spawnSync('sh', ['infra/images/web/entry.sh', 'check'], {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...Object.fromEntries(origins),
        R2_ACCOUNT: 'a',
        PRIVATE_NETWORK: 'private_ranges',
        WEBPUSH_PUBLIC_KEY: 'invented',
        PATH: `${folder}:${process.env.PATH}`,
        ...(release === undefined ? {} : { RELEASE: release }),
      },
    });
    return stdout + stderr;
  };

  test('defaults to development and exports valid release names', () => {
    expect(start(undefined)).toBe('development\n');
    expect(start('')).toBe('development\n');
    for (const release of ['0123456789abcdef', '1.2.3+build.4-rc1']) {
      expect(start(release)).toBe(`${release}\n`);
    }
  });
  test('refuses release names that would break /config.json', () => {
    for (const mark of ['"', '`', '{', '}', '\\', ' ', '\n', '<']) {
      expect(start(`rel${mark}1`)).toContain('has a character that no release name has');
    }
  });
  test('is included in /config.json with a development default', () => {
    const caddy = readFileSync(`${root}infra/web/web.caddy`, 'utf8');
    expect(caddy).toContain('"release":"{$RELEASE:development}"');
  });
});
