/** The file store of both servers: the bucket of `R2_BUCKET_FILES`. */
import { definePort } from '../wiring/define.ts';
import { createR2Store, parseR2Key } from './r2.ts';

export default definePort(['files'], ({ config, clock }) => ({
  files: createR2Store({
    account: config.values.R2_ACCOUNT,
    bucket: config.values.R2_BUCKET_FILES,
    credentials: () => parseR2Key(config.secret('R2_KEY_FILE')),
    clock,
  }),
}));
