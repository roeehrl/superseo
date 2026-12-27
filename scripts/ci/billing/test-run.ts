/**
 * The proof that NimerPay asks for before a product goes live (D47): it plays a purchase, a failed payment, a refund, a
 * renewal, a cancellation, and events twice and out of order, against the webhook address of the sandbox.
 *
 *   NIMERPAY_SANDBOX_KEY=<key> node scripts/ci/billing/test-run.ts [<seller>,<seller>]
 *
 * Without a seller it is all of the product's. One run gives one proof, for all its sellers. It is signed, is good for 30
 * days, and holds no secret: the owner hands it in at NimerPay in live. The address in billing/catalogue.yaml for the
 * sandbox has to answer, with the sandbox key and its webhook secret in the admin app.
 */
import { randomUUID } from 'node:crypto';
import { NimerPay } from 'nimerpay-sdk/client';
import { ApiError, NimerPayError } from 'nimerpay-sdk/errors';
import { finish, summarize } from '../common.ts';

export interface Proof {
  readonly problems: string[];
  /** For the page of the run. */
  readonly markdown: string;
}

const listed = (names: readonly string[]) => names.join(', ');
/** One line of a table, whatever a text from outside has in it. */
const cell = (text: string) => text.replaceAll(/\s+/g, ' ').replaceAll('|', '\\|');

export async function prove(
  pay: NimerPay,
  asked: { sellers: readonly string[]; ref: string; key: string },
): Promise<Proof> {
  let id: string;
  try {
    ({ id } = await pay.testRuns.start({
      sellers: asked.sellers,
      ref: asked.ref,
      idempotency_key: asked.key,
    }));
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    const why =
      error.code === 'test_run_running'
        ? 'Another test run of this product is going on. Start this again when it has ended, after 30 minutes at the latest.'
        : `NimerPay started no test run: ${error.message}`;
    return { problems: [why], markdown: why };
  }
  const run = await pay.testRuns.wait(id).catch((error: unknown) => {
    if (error instanceof Error && error.name === 'TimeoutError') return null;
    throw error;
  });
  if (run === null) {
    const why = `The test run ${id} has not ended within 15 minutes. Its page at NimerPay says how far it is.`;
    return { problems: [why], markdown: why };
  }

  const title = `### The test run ${run.id}: ${run.status}, for ${listed(run.sellers)}`;
  const short = run.scenarios.filter(({ status }) => status !== 'passed');
  const rows = short.map(
    ({ seller, title: what, status, detail }) =>
      `| ${[seller, what, status, detail].map(cell).join(' | ')} |`,
  );
  const table = rows.length === 0 ? [] : ['| Seller | What | | Why |', '|---|---|---|---|', ...rows, ''];
  if (run.status !== 'passed') {
    const problems = short.map((one) => `${one.seller}, ${one.title}: ${one.status}. ${one.detail}`);
    return {
      problems: problems.length > 0 ? problems : [`The test run ended as ${run.status} and did not say why.`],
      markdown: [title, '', ...table].join('\n'),
    };
  }
  if (run.attestation === null) {
    const why = `It passed, and there is no proof: ${run.no_attestation_because ?? 'NimerPay did not say why'}`;
    return { problems: [why], markdown: [title, '', why].join('\n') };
  }
  return {
    problems: [],
    markdown: [
      title,
      '',
      `The proof, for each of ${listed(run.sellers)}. Hand it in within 30 days, in live, on the page of the product:`,
      '',
      '```',
      run.attestation,
      '```',
    ].join('\n'),
  };
}

if (import.meta.main) {
  const { NIMERPAY_SANDBOX_KEY, GITHUB_SHA, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT } = process.env;
  const sellers = (process.argv[2] ?? '').split(',').flatMap((name) => name.trim() || []);
  if (!NIMERPAY_SANDBOX_KEY) finish(['Set NIMERPAY_SANDBOX_KEY to a sandbox key.'], '');
  else {
    try {
      const { problems, markdown } = await prove(NimerPay.sandbox(NIMERPAY_SANDBOX_KEY), {
        sellers,
        ref: `superseo@${GITHUB_SHA ?? 'by-hand'}`,
        // A job that is run again is a new run there, and a request that is only sent again is not.
        key: `superseo-test-run:${GITHUB_RUN_ID ?? randomUUID()}:${GITHUB_RUN_ATTEMPT ?? '1'}`,
      });
      summarize(markdown);
      finish(problems, 'The test run passed, and its proof is on the page of this run.');
    } catch (error) {
      if (!(error instanceof NimerPayError)) throw error;
      finish([error.message], '');
    }
  }
}
