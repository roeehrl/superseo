/**
 * Server-only catalogs kept under `catalog/en/server/` so app bundles stay lean and the generated area index
 * (which forbids duplicate `notice.*` keys and hyphenated identifier names) remains untouched.
 */
import type { Locale } from '../../../locales.ts';
import { catalogProblems, icuCatalogProblems } from '../../check.ts';
import { connectedEventsCatalogs, connectedEventsEn } from './connected-events.ts';
import { notifierCatalogs, notifierEn } from './notifier.ts';
import { refusalsCatalogs, refusalsEn } from './refusals.ts';
import { systemMailCatalogs, systemMailEn } from './system-mail.ts';

export {
  type ConnectedEventsCatalog,
  type ConnectedEventsKey,
  connectedEventsCatalogs,
  connectedEventsEn,
  formatConnectedEventsMessage,
} from './connected-events.ts';
export {
  formatNotifierMessage,
  getNotifierCatalog,
  type NotifierCatalog,
  type NotifierValue,
  type NotifierValues,
  type NotifierWordKey,
  notifierCatalogs,
  notifierEn,
} from './notifier.ts';
export {
  formatRefusalMessage,
  localizeRefusal,
  type RefusalCatalog,
  type RefusalKey,
  refusalsCatalogs,
  refusalsEn,
} from './refusals.ts';
export {
  formatSystemMail,
  type SystemMailCatalog,
  type SystemMailKey,
  systemMailCatalogs,
  systemMailEn,
} from './system-mail.ts';

/** Validates all server-side catalogs for one locale against English. */
export function serverCatalogProblems(locale: Locale): string[] {
  return [
    ...icuCatalogProblems(notifierEn, notifierCatalogs[locale]).map((problem) => `notifier:${problem}`),
    ...catalogProblems(systemMailEn, systemMailCatalogs[locale]).map((problem) => `system-mail:${problem}`),
    ...catalogProblems(connectedEventsEn, connectedEventsCatalogs[locale]).map(
      (problem) => `connected-events:${problem}`,
    ),
    ...catalogProblems(refusalsEn, refusalsCatalogs[locale]).map((problem) => `refusals:${problem}`),
  ];
}
