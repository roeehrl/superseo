/** Encryption at rest, the platform's own credentials and the passes of browser sessions. */
import { definePort } from '../../wiring/define.ts';
import { createSecrets } from './secrets.ts';

export default definePort(['secrets'], ({ config, clock, ids }) => ({
  secrets: createSecrets({
    masterKeys: config.secret('MASTER_KEY_FILE'),
    passKeys: config.secret('PASS_SIGNING_KEY_FILE'),
    clock,
    ids,
  }),
}));
