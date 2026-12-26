/**
 * Writes src/jobs/unbuilt.generated.json: the job kinds of the manifest that have no file in src/jobs.
 *
 *   pnpm --filter @superseo/worker generate
 */
import { writeFileSync } from 'node:fs';
import { jobs } from '@superseo/api-contract/manifest/jobs';
import { findUnbuilt, renderUnbuilt, unbuiltFile } from './unbuilt.ts';

const unbuilt = findUnbuilt();
writeFileSync(unbuiltFile, renderUnbuilt(unbuilt));
process.stdout.write(`Unbuilt: ${unbuilt.length} of ${jobs.length} job kinds\n`);
