/** The file store of both servers: the bucket of `R2_BUCKET_FILES`. */
import { dirname, join } from 'node:path';
import { definePort } from '../wiring/define.ts';
import { createLocalFileStore } from './local.ts';
import { createR2Store, parseR2Key } from './r2.ts';

export default definePort(['files'], ({ config, clock }) => ({
  files:
    config.values.DEPLOYMENT === 'development' && config.values.R2_ACCOUNT === 'development'
      ? createLocalFileStore({
          root: join(dirname(config.values.R2_KEY_FILE), 'files', config.values.R2_BUCKET_FILES),
          account: config.values.R2_ACCOUNT,
          bucket: config.values.R2_BUCKET_FILES,
          clock,
        })
      : createR2Store({
          account: config.values.R2_ACCOUNT,
          bucket: config.values.R2_BUCKET_FILES,
          credentials: () => parseR2Key(config.secret('R2_KEY_FILE')),
          clock,
        }),
}));
