/**
 * Person-facing HTTP refusal message templates. Programmatic `reason` codes stay unchanged, and MCP
 * callers keep English per `docs/design/05-apps.md` §7.
 */
import type { Refusal } from '@superseo/api-contract/primitives';
import { type AnyLocale, defaultLocale, type Locale, pseudoLocale, sourceLocale } from '../../../locales.ts';
import type { Message } from '../../../message.ts';
import { pseudoMessage } from '../../../pseudo.ts';
import { formatMessage } from '../../../translate.ts';

export const refusalsEn = {
  'refusal.next.no_such_address': 'There is no such address.',
  'refusal.next.sign_in_first': 'Sign in first.',
  'refusal.next.token_not_good': 'This token is not good here.',
  'refusal.next.session_other_org': 'This session is now in another organization.',
  'refusal.next.origin_mismatch': "This request did not come from the app's own page.",
  'refusal.next.whole_number': 'A whole number, 1 or more.',
  'refusal.next.body_wrong': 'The body is wrong.',
  'refusal.next.input_wrong': 'The input is wrong.',
  'refusal.next.login_ended': 'This login has ended or is past its time. The person approves a new one.',
  'refusal.next.view_as_over': 'This "View as" session is over. Start a new one.',
  'refusal.next.fresh_sign_in': 'This needs a sign-in of the last 10 minutes. Sign in again, then repeat it.',
  'refusal.next.not_member':
    'You are not a member of an organization here. Create one, or accept an invitation.',
  'refusal.next.view_as_no_release': 'Nothing is released from inside "View as".',
  'refusal.next.view_as_no_member':
    'No member is invited or changed from inside "View as". End the session first.',
  'refusal.next.view_as_not_org':
    '"View as" works in one organization, and {operation} is not about one. End the session first.',
  'refusal.next.org_suspended': 'This organization is suspended. Ask SuperSEO support.',
  'refusal.next.read_only': 'SuperSEO is read only for now. Ask SuperSEO support.',
  'refusal.next.read_only_reason':
    'SuperSEO is read only for now. The reason: {reason} Ask SuperSEO support.',
  'refusal.next.switch_on': 'The switch {switch} is on.',
  'refusal.next.switch_on_reason': 'The switch {switch} is on. The reason: {reason}',
  'refusal.next.agents_paused': 'The agents of this organization are paused.',
  'refusal.next.agents_stopped':
    'The agents of this organization are stopped by the platform. Ask SuperSEO support.',
  'refusal.next.wrong_product': 'This agent works for another product.',
  'refusal.next.no_longer_valid': 'What was asked no longer fits. Ask for it again.',
  'refusal.next.run_gone': 'The run that asked for it is gone. Ask for it again.',
  'refusal.next.not_found': 'There is no such {record} in this organization.',
  'refusal.next.role_needs': 'This needs the role {needs}.',
  'refusal.next.level_needs':
    'This login needs the level {needs}. The person approves a new login at that level.',
  'refusal.next.state_detail': 'It is {current}. {detail}',
  'refusal.next.never_standing':
    'Only a person does this, on {screen}. You may propose a standing approval, make one stricter, pause it or end it.',
  'refusal.next.never_screen': 'Only a person does this, on {screen}.',
  'refusal.next.limit_over': 'Over the limit of {amount} {name} {period}.',
} as const satisfies Record<string, Message>;

export type RefusalKey = keyof typeof refusalsEn;
export type RefusalCatalog = Readonly<Record<RefusalKey, Message>>;

export const refusalsCatalogs: Readonly<Record<Locale, RefusalCatalog>> = { en: refusalsEn };

const exactKeys = new Map<string, RefusalKey>([
  [refusalsEn['refusal.next.no_such_address'], 'refusal.next.no_such_address'],
  [refusalsEn['refusal.next.sign_in_first'], 'refusal.next.sign_in_first'],
  [refusalsEn['refusal.next.token_not_good'], 'refusal.next.token_not_good'],
  [refusalsEn['refusal.next.session_other_org'], 'refusal.next.session_other_org'],
  [refusalsEn['refusal.next.origin_mismatch'], 'refusal.next.origin_mismatch'],
  [refusalsEn['refusal.next.whole_number'], 'refusal.next.whole_number'],
  [refusalsEn['refusal.next.body_wrong'], 'refusal.next.body_wrong'],
  [refusalsEn['refusal.next.input_wrong'], 'refusal.next.input_wrong'],
  [refusalsEn['refusal.next.login_ended'], 'refusal.next.login_ended'],
  [refusalsEn['refusal.next.view_as_over'], 'refusal.next.view_as_over'],
  [refusalsEn['refusal.next.fresh_sign_in'], 'refusal.next.fresh_sign_in'],
  [refusalsEn['refusal.next.not_member'], 'refusal.next.not_member'],
  [refusalsEn['refusal.next.view_as_no_release'], 'refusal.next.view_as_no_release'],
  [refusalsEn['refusal.next.view_as_no_member'], 'refusal.next.view_as_no_member'],
  [refusalsEn['refusal.next.org_suspended'], 'refusal.next.org_suspended'],
  [refusalsEn['refusal.next.read_only'], 'refusal.next.read_only'],
  [refusalsEn['refusal.next.agents_paused'], 'refusal.next.agents_paused'],
  [refusalsEn['refusal.next.agents_stopped'], 'refusal.next.agents_stopped'],
  [refusalsEn['refusal.next.wrong_product'], 'refusal.next.wrong_product'],
  [refusalsEn['refusal.next.no_longer_valid'], 'refusal.next.no_longer_valid'],
  [refusalsEn['refusal.next.run_gone'], 'refusal.next.run_gone'],
]);

interface RefusalPattern {
  readonly key: RefusalKey;
  readonly pattern: RegExp;
  readonly extract: (match: RegExpExecArray) => Record<string, string>;
}

const patterns: readonly RefusalPattern[] = [
  {
    key: 'refusal.next.not_found',
    pattern: /^There is no such (.+) in this organization\.$/,
    extract: (match) => ({ record: match[1] ?? '' }),
  },
  {
    key: 'refusal.next.role_needs',
    pattern: /^This needs the role (.+)\.$/,
    extract: (match) => ({ needs: match[1] ?? '' }),
  },
  {
    key: 'refusal.next.level_needs',
    pattern: /^This login needs the level (.+)\. The person approves a new login at that level\.$/,
    extract: (match) => ({ needs: match[1] ?? '' }),
  },
  {
    key: 'refusal.next.view_as_not_org',
    pattern: /^"View as" works in one organization, and (.+) is not about one\. End the session first\.$/,
    extract: (match) => ({ operation: match[1] ?? '' }),
  },
  {
    key: 'refusal.next.never_standing',
    pattern:
      /^Only a person does this, on (.+)\. You may propose a standing approval, make one stricter, pause it or end it\.$/,
    extract: (match) => ({ screen: match[1] ?? '' }),
  },
  {
    key: 'refusal.next.never_screen',
    pattern: /^Only a person does this, on (.+)\.$/,
    extract: (match) => ({ screen: match[1] ?? '' }),
  },
  {
    key: 'refusal.next.read_only_reason',
    pattern: /^SuperSEO is read only for now\. The reason: (.+) Ask SuperSEO support\.$/,
    extract: (match) => ({ reason: match[1] ?? '' }),
  },
  {
    key: 'refusal.next.switch_on_reason',
    pattern: /^The switch (.+) is on\. The reason: (.+)$/,
    extract: (match) => ({ switch: match[1] ?? '', reason: match[2] ?? '' }),
  },
  {
    key: 'refusal.next.switch_on',
    pattern: /^The switch (.+) is on\.$/,
    extract: (match) => ({ switch: match[1] ?? '' }),
  },
  {
    key: 'refusal.next.limit_over',
    pattern: /^Over the limit of (\d+) (.+) ([^.]+)\.$/,
    extract: (match) => ({ amount: match[1] ?? '', name: match[2] ?? '', period: match[3] ?? '' }),
  },
  {
    key: 'refusal.next.state_detail',
    pattern: /^It is ([^.]+)\. (.+)$/s,
    extract: (match) => ({ current: match[1] ?? '', detail: match[2] ?? '' }),
  },
];

export function formatRefusalMessage(
  locale: AnyLocale,
  key: RefusalKey,
  values: Readonly<Record<string, string | number>> = {},
): string {
  const catalog = refusalsCatalogs[sourceLocale(locale)] ?? refusalsEn;
  const message = catalog[key];
  return formatMessage(locale, locale === pseudoLocale.key ? pseudoMessage(message) : message, values);
}

/**
 * Localizes the person-facing `refusal.next.text` when it matches a known refusal template, keeping
 * programmatic `reason`, `needs`, `field`, and navigation fields intact.
 */
export function localizeRefusal(locale: AnyLocale, refusal: Refusal): Refusal {
  if (locale === defaultLocale || refusal.next === undefined) return refusal;
  const text = refusal.next.text;
  const exactKey = exactKeys.get(text);
  if (exactKey !== undefined) {
    return { ...refusal, next: { ...refusal.next, text: formatRefusalMessage(locale, exactKey) } };
  }
  for (const { key, pattern, extract } of patterns) {
    const match = pattern.exec(text);
    if (match !== null) {
      return {
        ...refusal,
        next: { ...refusal.next, text: formatRefusalMessage(locale, key, extract(match)) },
      };
    }
  }
  return refusal;
}
