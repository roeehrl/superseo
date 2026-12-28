// Generated from the files of this folder. Do not edit it by hand:
//   pnpm --filter @superseo/i18n generate
import type { ScreenFiles } from '../screen-files.ts';

export const adminFiles: ScreenFiles = {
  en: {
    AdminAI: () => import('./en/screens/admin/AdminAI.ts'),
    AdminAbuse: () => import('./en/screens/admin/AdminAbuse.ts'),
    AdminConnectors: () => import('./en/screens/admin/AdminConnectors.ts'),
    AdminCustomers: () => import('./en/screens/admin/AdminCustomers.ts'),
    AdminEvaluations: () => import('./en/screens/admin/AdminEvaluations.ts'),
    AdminInstructions: () => import('./en/screens/admin/AdminInstructions.ts'),
    AdminKnowledge: () => import('./en/screens/admin/AdminKnowledge.ts'),
    AdminOperations: () => import('./en/screens/admin/AdminOperations.ts'),
    AdminRecords: () => import('./en/screens/admin/AdminRecords.ts'),
    AdminRoutes: () => import('./en/screens/admin/AdminRoutes.ts'),
    AdminRulebook: () => import('./en/screens/admin/AdminRulebook.ts'),
    AdminRunners: () => import('./en/screens/admin/AdminRunners.ts'),
    AdminSupport: () => import('./en/screens/admin/AdminSupport.ts'),
    SignIn: () => import('./en/screens/main/SignIn.ts'),
  },
};
