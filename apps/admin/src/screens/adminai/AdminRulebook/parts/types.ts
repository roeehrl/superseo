/** Shared types and word maps for AdminRulebook. Chapter 18b section 5.13. */
import { type Locale, routeWord, textTierWord } from '@superseo/i18n';
import type { DataOf, PageWords } from '@superseo/screens/define';

export type VenueList = DataOf<'admin', 'venue.list'>;
export type VenueRow = VenueList['items'][number];
export type VenueProposal = VenueList['waiting_changes'][number];
export type DatedChange = VenueList['dated_changes'][number];
export type VenueDetailAnswer = DataOf<'admin', 'venue.get'>;
export type VenueCheck = VenueDetailAnswer['proposed'][number];
export type VenueFull = NonNullable<VenueDetailAnswer['venue']>;
export type SelfPromotion = NonNullable<VenueFull['self_promotion']>;

export const filterWords = {
  all: 'adminRulebook.filter.all',
  networks: 'adminRulebook.filter.networks',
  communities: 'adminRulebook.filter.communities',
  due: 'adminRulebook.filter.due',
  changed: 'adminRulebook.filter.changed',
} as const;

export const resultWords = {
  pending: 'adminRulebook.change.result_pending',
  no_change: 'adminRulebook.change.result_no_change',
  tightened: 'adminRulebook.change.result_tightened',
  loosened: 'adminRulebook.change.result_loosened',
  could_not_read: 'adminRulebook.change.result_could_not_read',
  new_entry: 'adminRulebook.change.result_new_entry',
} as const;

export const triggerWords = {
  schedule: 'adminRulebook.trigger.schedule',
  removal: 'adminRulebook.trigger.removal',
  account_warning: 'adminRulebook.trigger.account_warning',
  research_finding: 'adminRulebook.trigger.research_finding',
  dated_change: 'adminRulebook.trigger.dated_change',
  report: 'adminRulebook.trigger.report',
  launch: 'adminRulebook.trigger.launch',
  admin: 'adminRulebook.trigger.admin',
} as const satisfies Record<VenueProposal['trigger'], string>;

export const selfPromotionWords = {
  welcome: 'adminRulebook.self_promotion.welcome',
  case_by_case: 'adminRulebook.self_promotion.case_by_case',
  limited: 'adminRulebook.self_promotion.limited',
  banned: 'adminRulebook.self_promotion.banned',
} as const satisfies Record<SelfPromotion, string>;

export const fieldWords: Readonly<Record<string, Parameters<PageWords['t']>[0]>> = {
  name: 'adminRulebook.field.name',
  url: 'adminRulebook.field.url',
  hosts: 'adminRulebook.field.hosts',
  directory_kind: 'adminRulebook.field.directory_kind',
  sign_in_required: 'adminRulebook.field.sign_in_required',
  listen_route: 'adminRulebook.field.listen_route',
  post_route: 'adminRulebook.field.post_route',
  reply_route: 'adminRulebook.field.reply_route',
  text_tier: 'adminRulebook.field.text_tier',
  tier_reason: 'adminRulebook.field.tier_reason',
  self_promotion: 'adminRulebook.field.self_promotion',
  disclosure_maker: 'adminRulebook.field.disclosure_maker',
  disclosure_ai: 'adminRulebook.field.disclosure_ai',
  pacing: 'adminRulebook.field.pacing',
  account_gates: 'adminRulebook.field.account_gates',
  stale_after_hours: 'adminRulebook.field.stale_after_hours',
  rules_source: 'adminRulebook.field.rules_source',
  rules: 'adminRulebook.field.rules',
  works_there: 'adminRulebook.field.works_there',
  gets_removed: 'adminRulebook.field.gets_removed',
  automation_rule: 'adminRulebook.field.automation_rule',
  automation_rule_read_on: 'adminRulebook.field.automation_rule_read_on',
  account_risk: 'adminRulebook.field.account_risk',
  fields: 'adminRulebook.field.fields',
  browser_rule: 'adminRulebook.field.browser_rule',
  tags: 'adminRulebook.field.tags',
  title_form: 'adminRulebook.field.title_form',
  links_max: 'adminRulebook.field.links_max',
  language: 'adminRulebook.field.language',
  verify_every_days: 'adminRulebook.field.verify_every_days',
};

export function fieldLabel(field: string, t: PageWords['t']): string {
  const key = fieldWords[field];
  return key === undefined ? field.replaceAll('_', ' ') : t(key as 'adminRulebook.field.name');
}

export function routeLabel(
  route: 'api' | 'browser' | 'by_hand' | 'pull_request' | 'none',
  t: PageWords['t'],
  locale: Locale,
): string {
  return route === 'none' ? t('adminRulebook.route.none') : routeWord(locale, route);
}

export function resultTone(result: VenueProposal['result']): 'fair' | 'foul' | 'watch' | 'magenta' | 'plain' {
  switch (result) {
    case 'tightened':
      return 'magenta';
    case 'loosened':
      return 'watch';
    case 'could_not_read':
      return 'foul';
    case 'no_change':
      return 'fair';
    default:
      return 'plain';
  }
}

export function formatDiffValue(field: string, value: unknown, t: PageWords['t'], locale: Locale): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? t('adminRulebook.value.yes') : t('adminRulebook.value.no');
  if (typeof value === 'string') {
    if (
      (field === 'post_route' || field === 'reply_route' || field === 'listen_route') &&
      (value === 'api' ||
        value === 'browser' ||
        value === 'by_hand' ||
        value === 'pull_request' ||
        value === 'none')
    ) {
      return routeLabel(value, t, locale);
    }
    if (
      field === 'text_tier' &&
      (value === 'brief_only' || value === 'assisted_draft' || value === 'draft_ok')
    ) {
      return textTierWord(locale, value);
    }
    if (field === 'self_promotion' && value in selfPromotionWords) {
      return t(selfPromotionWords[value as SelfPromotion]);
    }
    return value;
  }
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return '—';
    return value
      .map((entry) =>
        typeof entry === 'object' && entry !== null && 'text' in entry && typeof entry.text === 'string'
          ? entry.text
          : formatDiffValue(field, entry, t, locale),
      )
      .join('; ');
  }
  return JSON.stringify(value);
}

export function isSafeHttpUrl(url: string | null): url is string {
  if (url === null || !URL.canParse(url)) return false;
  const proto = new URL(url).protocol;
  return proto === 'https:' || proto === 'http:';
}
