// Generated from the files of this folder. Do not edit it by hand:
//   pnpm --filter @superseo/i18n generate
import type { ScreenFiles } from '../screen-files.ts';

export const adminFiles: ScreenFiles = {
  en: {
    AdminAbuse: () => import('./en/screens/admin/AdminAbuse.ts'),
    AdminConnectors: () => import('./en/screens/admin/AdminConnectors.ts'),
    AdminCustomers: () => import('./en/screens/admin/AdminCustomers.ts'),
    AdminOperations: () => import('./en/screens/admin/AdminOperations.ts'),
    SignIn: () => import('./en/screens/main/SignIn.ts'),
  },
};
