import { load } from 'nimerpay-sdk/catalogue';
import type { NimerPay } from 'nimerpay-sdk/client';
import { FakeNimerPay } from 'nimerpay-sdk/testing';
import { describe, expect, test } from 'vitest';
import { prove } from '../billing/test-run.ts';
import { root } from '../common.ts';

const asked = { sellers: ['us-llc', 'il-dealer'], ref: 'superseo@abc', key: 'superseo-test-run:7:1' };

/** A sandbox whose test run is over as soon as it was started, so that nobody waits. */
function world(end: (fake: FakeNimerPay, id: string) => void): { fake: FakeNimerPay; pay: NimerPay } {
  const fake = new FakeNimerPay({
    product: 'superseo',
    manifest: load(`${root}billing/catalogue.yaml`),
  });
  const pay = fake.client();
  const start = pay.testRuns.start.bind(pay.testRuns);
  pay.testRuns.start = async (options) => {
    const run = await start(options);
    end(fake, run.id);
    return run;
  };
  return { fake, pay };
}

describe('the proof for going live', () => {
  test('is the one of the run, named with every seller that it is for', async () => {
    const { fake, pay } = world((sandbox, id) => sandbox.finishTestRun(id));
    const { problems, markdown } = await prove(pay, asked);
    expect(problems).toEqual([]);
    expect(markdown.match(/np_attestation_of_the_fake/g)).toHaveLength(1);
    expect(markdown).toContain('for each of us-llc, il-dealer');
    expect([...fake.test_runs.values()]).toMatchObject([{ sellers: asked.sellers, ref: 'superseo@abc' }]);
  });
  test('is for all the sellers of the product where none is named', async () => {
    const { pay } = world((sandbox, id) => sandbox.finishTestRun(id));
    expect((await prove(pay, { ...asked, sellers: [] })).markdown).toContain('for each of il-dealer, us-llc');
  });
  test('is not there where something failed, and each such thing is said', async () => {
    const { pay } = world((sandbox, id) => {
      const scenario = { seller: 'us-llc', scenario: 'x', ms: 1 };
      const run = sandbox.test_runs.get(id);
      if (run !== undefined) {
        run.scenarios = [
          { ...scenario, title: 'A purchase', status: 'passed', detail: '' },
          {
            ...scenario,
            title: 'A refund',
            status: 'failed',
            detail: 'The product answered 503 |\nto refund',
          },
        ];
      }
      sandbox.finishTestRun(id, { status: 'failed' });
    });
    const { problems, markdown } = await prove(pay, asked);
    expect(problems).toEqual(['us-llc, A refund: failed. The product answered 503 |\nto refund']);
    expect(markdown).toContain('| us-llc | A refund | failed | The product answered 503 \\| to refund |');
    expect(markdown).not.toContain('A purchase');
    expect(markdown).not.toContain('np_attestation');
  });
  test('is missed, and the reason said, where a run passed without one', async () => {
    const { pay } = world((sandbox, id) => {
      sandbox.finishTestRun(id);
      Object.assign(sandbox.test_runs.get(id) ?? {}, {
        attestation: null,
        no_attestation_because: 'This system has no key to sign with.',
      });
    });
    expect((await prove(pay, asked)).problems).toEqual([
      'It passed, and there is no proof: This system has no key to sign with.',
    ]);
  });
  test('has to wait while another run goes on, and a request that is sent again is the same run', async () => {
    const { fake, pay } = world(() => {});
    await pay.testRuns.start({ idempotency_key: 'another' });
    expect((await prove(pay, asked)).problems).toEqual([expect.stringContaining('is going on')]);
    expect(fake.test_runs.size).toBe(1);
  });
});
