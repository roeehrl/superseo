/**
 * Writes src/providers/unbuilt.generated.json: the providers that need an adapter and have none.
 *
 *   pnpm --filter @superseo/connectors generate
 */
import { writeFileSync } from 'node:fs';
import { neededProviders } from '../src/core/needed.ts';
import { findUnbuilt, renderUnbuilt, unbuiltFile } from './unbuilt.ts';

const unbuilt = await findUnbuilt();
writeFileSync(unbuiltFile, renderUnbuilt(unbuilt));
process.stdout.write(`Unbuilt: ${unbuilt.length} of ${neededProviders.length} provider adapters\n`);
