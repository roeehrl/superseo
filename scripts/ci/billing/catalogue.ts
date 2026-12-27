/**
 * The catalogue file against what NimerPay holds (D47).
 *
 *   NIMERPAY_SANDBOX_KEY=<key> node scripts/ci/billing/catalogue.ts plan sandbox    what a push of the file would change
 *   NIMERPAY_SANDBOX_KEY=<key> node scripts/ci/billing/catalogue.ts pull sandbox    writes the file, before an edit of it
 *
 * The other system is `live`, with NIMERPAY_LIVE_KEY. `npay` has both commands too. But its `plan` ends well where the file is
 * older than the catalogue, which a push then refuses, and its `pull` drops the rules at the top of the file.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { DEFAULT_FILE, dump, load } from 'nimerpay-sdk/catalogue';
import { KEYS } from 'nimerpay-sdk/cli';
import { NimerPay } from 'nimerpay-sdk/client';
import { NimerPayError } from 'nimerpay-sdk/errors';
import { finish, root, summarize } from '../common.ts';

type System = keyof typeof KEYS;

/** The comments and empty lines before the first thing that the file says. */
const top = (text: string) => /^(?:[ \t]*(?:#.*)?\r?\n)*/.exec(text)?.[0] ?? '';

export async function plan(pay: NimerPay, file: string, system: System) {
  const found = await pay.catalogue.plan(load(file));
  // As `npay catalogue push` decides it: what is there already is never sent, whatever version the file names.
  return {
    problems:
      found.stale && found.changes.length > 0
        ? [
            `${DEFAULT_FILE} does not know the present catalogue of ${system}, v${found.current_version}, so a push would be refused. ` +
              `Run \`node scripts/ci/billing/catalogue.ts pull ${system}\`, and bring your change back in.`,
          ]
        : [],
    markdown: `### What this would change in ${system}\n\n\`\`\`yaml\n${dump(found).trimEnd()}\n\`\`\``,
  };
}

export async function pull(pay: NimerPay, file: string): Promise<void> {
  const found = await pay.catalogue.get();
  const text = found.file || dump(found.manifest);
  writeFileSync(file, top(readFileSync(file, 'utf8')) + text.slice(top(text).length));
}

if (import.meta.main) {
  const [what, system] = process.argv.slice(2);
  if ((what !== 'plan' && what !== 'pull') || (system !== 'sandbox' && system !== 'live')) {
    process.stderr.write('node scripts/ci/billing/catalogue.ts <plan or pull> <sandbox or live>\n');
    process.exit(2);
  }
  const key = process.env[KEYS[system]];
  const file = `${root}${DEFAULT_FILE}`;
  try {
    if (!key) throw new NimerPayError(`Set ${KEYS[system]} to a ${system} key.`);
    // The rule that a live key is for production is one for a server. This only reads.
    const pay = system === 'live' ? NimerPay.live(key, { deployment: 'production' }) : NimerPay.sandbox(key);
    if (what === 'plan') {
      const { problems, markdown } = await plan(pay, file, system);
      summarize(markdown);
      finish(problems, 'A push would be taken.');
    } else {
      await pull(pay, file);
      finish([], `Wrote ${DEFAULT_FILE} from ${system}. Look at the difference before you change it.`);
    }
  } catch (error) {
    if (!(error instanceof NimerPayError)) throw error;
    finish([error.message], '');
  }
}
