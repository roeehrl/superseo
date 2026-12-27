// Generated from the files of this folder. Do not edit it by hand:
//   pnpm --filter @superseo/i18n generate
import type { ScreenFiles } from '../screen-files.ts';

export const mainFiles: ScreenFiles = {
  en: {
    AgentLogins: () => import('./en/screens/main/AgentLogins.ts'),
    Connections: () => import('./en/screens/main/Connections.ts'),
    PhoneNotifications: () => import('./en/screens/main/PhoneNotifications.ts'),
  },
};
