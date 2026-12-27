/**
 * Writes src/providers/unbuilt.generated.json, the providers that need an adapter and have none, and the table of
 * README.md.
 *
 *   pnpm --filter @superseo/connectors generate
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { neededProviders } from '../src/core/needed.ts';
import { readmeFile, renderReadme } from './readme.ts';
import { findUnbuilt, renderUnbuilt, unbuiltFile } from './unbuilt.ts';

const unbuilt = await findUnbuilt();
writeFileSync(unbuiltFile, renderUnbuilt(unbuilt));
writeFileSync(readmeFile, await renderReadme(readFileSync(readmeFile, 'utf8')));
process.stdout.write(`Unbuilt: ${unbuilt.length} of ${neededProviders.length} provider adapters\n`);
