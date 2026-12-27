/**
 * Makes the index of the catalogs from the files that are there.
 *
 *   pnpm --filter @superseo/i18n generate
 */
import { catalogFolder, problemsOf, readCatalogs, renderAll, writeWhole } from './files.ts';

const files = readCatalogs();
const problems = problemsOf(files);
for (const problem of problems) process.stderr.write(`${problem}\n`);
if (problems.length > 0) process.exit(1);
for (const [name, text] of Object.entries(renderAll(files))) writeWhole(new URL(name, catalogFolder), text);
for (const { locale, areas, screens } of files) {
  process.stdout.write(
    `${locale}: ${areas.length} areas, ${screens.main.length} main screens, ${screens.admin.length} admin screens\n`,
  );
}
