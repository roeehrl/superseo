/** Every provider that needs an adapter has one or stands on the list, and a program can ask which are missing. */
import { readFileSync } from 'node:fs';
import { providers } from '@superseo/api-contract/manifest/providers';
import { expect, test } from 'vitest';
import { findUnbuilt, renderUnbuilt, unbuiltFile } from '../scripts/unbuilt.ts';
import { loadConnectors } from '../src/core/load.ts';
import { missingAdapters, neededProviders } from '../src/core/needed.ts';
import { consentConnector, keyConnector } from './sample.ts';

test('every provider is built once, or on the list of what is not', async () => {
  const built = (await loadConnectors()).map(({ provider }) => provider as string);
  const listed = JSON.parse(readFileSync(unbuiltFile, 'utf8')) as string[];
  expect(listed.filter((key) => built.includes(key))).toEqual([]);
  expect([...built, ...listed]).toEqual(expect.arrayContaining([...neededProviders]));
  expect(listed.filter((key) => !(neededProviders as readonly string[]).includes(key))).toEqual([]);
});

test('the list is as the generator writes it', async () => {
  expect(readFileSync(unbuiltFile, 'utf8')).toBe(renderUnbuilt(await findUnbuilt()));
});

test('everything that a customer connects needs an adapter, and no place does', () => {
  const needed = new Set<string>(neededProviders);
  const of = (role: string) => providers.filter((entry) => entry.role === role).map(({ key }) => key);
  expect(of('customer_connection').filter((key) => !needed.has(key))).toEqual([]);
  expect([...of('place'), ...of('sampling_account')].filter((key) => needed.has(key))).toEqual([]);
  expect(needed.has('web_search')).toBe(true);
  expect(needed.has('mail')).toBe(false);
});

test('an empty set of adapters misses all of them, and each one that is loaded leaves the list', () => {
  expect(missingAdapters([])).toEqual(neededProviders);
  const loaded = [keyConnector, consentConnector];
  const names = loaded.map(({ provider }): string => provider);
  expect(missingAdapters(loaded)).toEqual(neededProviders.filter((key) => !names.includes(key)));
});
