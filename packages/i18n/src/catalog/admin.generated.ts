// Generated from the files of this folder. Do not edit it by hand:
//   pnpm --filter @superseo/i18n generate
import type { ScreenFiles } from '../screen-files.ts';

export const adminFiles: ScreenFiles = {
  en: {
    AdminConnectors: () => import('./en/screens/admin/AdminConnectors.ts'),
    SignIn: () => import('./en/screens/main/SignIn.ts'),
  },
};
