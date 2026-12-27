/** The names of the test's installation. A browser of a test is sent to this machine for every one of them. */
import { testOrigins } from '../../../../services/api/src/testing.ts';

export type AppName = 'app' | 'admin';

export const origins = {
  app: testOrigins.APP_ORIGIN,
  api: testOrigins.API_ORIGIN,
  admin: testOrigins.ADMIN_ORIGIN,
  adminApi: testOrigins.ADMIN_API_ORIGIN,
  /** The page of Google where a person picks an account. */
  google: 'https://accounts.google.com',
  /** Where the browser gets and puts a file: the file store itself, by a signed address. */
  files: 'https://account.r2.cloudflarestorage.com',
} as const;
export type OriginName = keyof typeof origins;

/** The API that an app calls. */
export const apiOf = { app: origins.api, admin: origins.adminApi } as const satisfies Record<AppName, string>;
