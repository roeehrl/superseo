// Generated from the files of this folder. Do not edit it by hand:
//   pnpm --filter @superseo/i18n generate
type AgentLogins = typeof import('./en/screens/main/AgentLogins.ts').default;
type Connections = typeof import('./en/screens/main/Connections.ts').default;
type PhoneNotifications = typeof import('./en/screens/main/PhoneNotifications.ts').default;
type AdminConnectors = typeof import('./en/screens/admin/AdminConnectors.ts').default;

export interface ScreenCatalog extends AgentLogins, Connections, PhoneNotifications, AdminConnectors {}
