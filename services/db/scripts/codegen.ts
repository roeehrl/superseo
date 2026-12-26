/**
 * Writes src/schema.generated.ts, the Kysely types of every table, from a database that has just been
 * migrated. With --check it changes nothing and fails when the file is out of date.
 *
 *   pnpm --filter @superseo/db codegen
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { onlyFromEnvironment } from '../src/migrate.ts';
import { createTestDatabase } from '../src/testing/index.ts';

const output = fileURLToPath(new URL('../src/schema.generated.ts', import.meta.url));
const cli = fileURLToPath(new URL('../node_modules/kysely-codegen/dist/cli/bin.js', import.meta.url));

// The file is one for everyone, so it is never written from a part of the migrations.
if (onlyFromEnvironment() !== undefined) throw new Error('Unset SUPERSEO_DB_ONLY to write the types');

const database = await createTestDatabase();
const directory = mkdtempSync(`${tmpdir()}/superseo-codegen-`);
let types: string;
try {
  const file = `${directory}/schema.ts`;
  execFileSync(process.execPath, [
    cli,
    '--dialect=postgres',
    `--url=${database.url}`,
    '--default-schema=public',
    '--include-pattern=public.*',
    // As src/pool.ts reads them.
    '--date-parser=string',
    '--type-mapping={"int8":"number"}',
    `--out-file=${file}`,
  ]);
  const header =
    '// Generated from services/db/migrations. Do not edit it by hand:\n//   pnpm --filter @superseo/db codegen\n';
  types = header + readFileSync(file, 'utf8').replace(/^\/\*\*[\s\S]*?\*\/\n+/, '');
} finally {
  rmSync(directory, { recursive: true });
  await database.drop();
}

if (!process.argv.includes('--check')) {
  writeFileSync(output, types);
} else if (readFileSync(output, 'utf8') !== types) {
  process.stderr.write('src/schema.generated.ts is out of date. Run: pnpm --filter @superseo/db codegen\n');
  process.exitCode = 1;
}
