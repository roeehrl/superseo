/** The program of step 2 of ./rotation.ts. It reads DATABASE_URL_FILE and MASTER_KEY_FILE. */
import { readFileSync } from 'node:fs';
import { systemClock } from '@superseo/api-contract/primitives';
import { createDatabase } from '@superseo/db';
import { readMasterKeys } from './keys.ts';
import { rewrapDataKeys } from './rotation.ts';

const read = (name: string): string => {
  const path = process.env[name];
  if (path === undefined) throw new Error(`Set ${name}`);
  return readFileSync(path, 'utf8').trim();
};

const connectionString = read('DATABASE_URL_FILE');
const clock = systemClock;
const api = createDatabase({ connectionString, role: 'superseo_api', clock });
const system = createDatabase({ connectionString, role: 'superseo_system', clock });
try {
  const keys = readMasterKeys(read('MASTER_KEY_FILE'));
  const { organizations, platform, left } = await rewrapDataKeys({ api, system, keys });
  process.stdout.write(
    `Wrapped again with ${keys.current.id}: ${organizations} of organizations, ${platform} of the platform.\n` +
      (left === 0
        ? 'Nothing is left on another key. The old line can go.\n'
        : `${left} changed meanwhile. Run it again before the old line goes.\n`),
  );
  if (left > 0) process.exitCode = 1;
} finally {
  await api.close();
  await system.close();
}
