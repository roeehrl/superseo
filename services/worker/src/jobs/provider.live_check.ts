/**
 * Asks one provider of models, with the key that is stored, whether it serves, and keeps the answer. Chapter 22
 * section 16.1, chapter 24 section 8. The key is opened in this process alone, for the length of the call.
 *
 * A key that is rejected and a provider that is down are answers, and no failure of the job. One that is switched
 * off is asked too: a person tries its key before switching it on.
 */
import { storeProviderChecks } from '@superseo/llm';
import { z } from 'zod';
import { defineJob, GiveUpError } from '../define.ts';

export default defineJob({
  kind: 'provider.live_check',
  payload: z.object({ provider: z.string().min(1) }),
  async run({ admin, clock, log, ports }, { provider }) {
    const result = (await storeProviderChecks(ports.model, admin, clock, provider)).get(provider);
    if (result === undefined) throw new GiveUpError(`There is no provider ${provider}`);
    log.info({ provider, ok: result.ok, ms: result.ms }, 'The provider was asked');
  },
});
