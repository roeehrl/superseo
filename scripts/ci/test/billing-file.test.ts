/** scripts/ci/billing/catalogue.ts: a file that a push would refuse is seen in the pull request, and a pull keeps its rules. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_FILE, load } from 'nimerpay-sdk/catalogue';
import { FakeNimerPay } from 'nimerpay-sdk/testing';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { plan, pull } from '../billing/catalogue.ts';
import { root } from '../common.ts';

const committed = readFileSync(`${root}${DEFAULT_FILE}`, 'utf8');
const rules = committed.slice(0, committed.indexOf('languages:'));
let folder = '';
let file = '';
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'superseo-catalogue-'));
  file = join(folder, 'catalogue.yaml');
  writeFileSync(file, committed);
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const dearer = () => writeFileSync(file, readFileSync(file, 'utf8').replace(/USD: 19\b/, 'USD: 21'));

test('a change of a file that was not pulled is refused, and one after a pull is taken', async () => {
  const pay = new FakeNimerPay({ product: 'superseo', manifest: load(file) }).client();
  // The file as it was sent is no older one, whatever it says of its version.
  expect((await plan(pay, file, 'sandbox')).problems).toEqual([]);

  dearer();
  const { problems, markdown } = await plan(pay, file, 'sandbox');
  expect(problems).toEqual([expect.stringContaining('catalogue.ts pull sandbox')]);
  expect(markdown).toContain('stale: true');

  await pull(pay, file);
  dearer();
  expect(load(file)).toMatchObject({ based_on: 'v1', plans: { solo: { prices: [{ USD: 21 }, {}] } } });
  expect((await plan(pay, file, 'sandbox')).problems).toEqual([]);
  expect((await pay.catalogue.apply(load(file))).number).toBe(2);
});

test('a pull keeps the rules at the top of the file, once', async () => {
  const pay = new FakeNimerPay({ product: 'superseo', manifest: load(file) }).client();
  expect(rules).toContain('PROPOSED');
  await pull(pay, file);
  await pull(pay, file);
  const text = readFileSync(file, 'utf8');
  expect(text.startsWith(rules)).toBe(true);
  expect(text.split('PROPOSED')).toHaveLength(2);
  const { based_on, base_check, ...rest } = load(file);
  expect(based_on).toBe('v1');
  expect(rest).toEqual(load(`${root}${DEFAULT_FILE}`));
});
