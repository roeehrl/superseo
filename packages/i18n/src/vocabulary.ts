/**
 * The word for a value of the product, by the lists of the manifests. A screen, a notice and an email say the
 * same word for the same thing (17 section 4.1).
 */
import type { AdminRole, LoginLevel, MainRole } from '@superseo/api-contract/manifest/access';
import type {
  GuardrailCheckKey,
  ObservabilityLevel,
  PostingRoute,
  TextTier,
} from '@superseo/api-contract/manifest/guardrails';
import type { StandingKind } from '@superseo/api-contract/manifest/standing-kinds';
import type { RefusalReason, Urgency } from '@superseo/api-contract/primitives';
import type { Effect, NeverReason, Release } from '@superseo/api-contract/registry';
import type { EnglishCatalog, MessageKey } from './catalog/index.ts';
import type { AnyLocale } from './locales.ts';
import type { WordedScreen } from './screen-files.ts';
import { translate } from './translate.ts';

type KeysOf<Prefix extends string> = Extract<MessageKey, `${Prefix}.${string}`>;
type Rest<Prefix extends string> = KeysOf<Prefix> extends `${Prefix}.${infer Name}` ? Name : never;

/** The machines that have words: a table, or `tasks.gates` for the gates of a task. */
export type StateMachineName =
  Rest<'state'> extends infer Name
    ? Name extends `tasks.gates.${string}`
      ? 'tasks.gates'
      : Name extends `${infer Machine}.${string}`
        ? Machine
        : never
    : never;
export type StateOf<Machine extends StateMachineName> = keyof EnglishCatalog extends infer Key
  ? Key extends `state.${Machine}.${infer State}`
    ? State extends `${string}.${string}`
      ? never
      : State
    : never
  : never;

export type ReplyKind = Rest<'reply_kind'>;
export type ShowingLevel = Rest<'showing'>;
export type AppMode = Rest<'mode'>;
export type AppTheme = Rest<'theme'>;
/** What holds a `show` back (18b section 4.6). */
export type HeldReason = Rest<'held'>;
export type MarkKind = Rest<'mark'>;
export type MenuGroup = Rest<'menu'>;
export type PhoneTab = Rest<'phone_tab'>;
export type NumberGap = Exclude<Rest<'gap'>, 'under'>;
export type WindowKey = Exclude<Rest<'window'>, 'between'>;

/** Every word of a family is a message with no places. */
const word = (locale: AnyLocale, key: string): string => translate(locale, key as KeysOf<'role'>);

export const roleWord = (locale: AnyLocale, role: MainRole) => word(locale, `role.${role}`);
export const staffRoleWord = (locale: AnyLocale, role: AdminRole) => word(locale, `staff_role.${role}`);
export const levelWord = (locale: AnyLocale, level: LoginLevel) => word(locale, `level.${level}`);
export const urgencyWord = (locale: AnyLocale, urgency: Urgency) => word(locale, `urgency.${urgency}`);
export const textTierWord = (locale: AnyLocale, tier: TextTier) => word(locale, `text_tier.${tier}`);
export const routeWord = (locale: AnyLocale, route: PostingRoute) => word(locale, `route.${route}`);
export const checkWord = (locale: AnyLocale, check: GuardrailCheckKey) => word(locale, `check.${check}`);
export const replyKindWord = (locale: AnyLocale, kind: ReplyKind) => word(locale, `reply_kind.${kind}`);
/** What a standing approval lets go: "Posts through the API". Its name is `useStandingName` of the screens. */
export const standingKindWord = (locale: AnyLocale, kind: StandingKind) =>
  word(locale, `standing_kind.${kind}`);
export const showingWord = (locale: AnyLocale, level: ShowingLevel) => word(locale, `showing.${level}`);
export const observabilityWord = (locale: AnyLocale, level: ObservabilityLevel) =>
  word(locale, `observability.${level}`);
export const modeWord = (locale: AnyLocale, mode: AppMode) => word(locale, `mode.${mode}`);
export const themeWord = (locale: AnyLocale, theme: AppTheme) => word(locale, `theme.${theme}`);

/** A role of either app, as a sentence needs it: "an admin". */
export const aRole = (locale: AnyLocale, role: MainRole | AdminRole) => word(locale, `a_role.${role}`);
/** Beside a control that the role may not use: "Needs an admin". */
export const needsRole = (locale: AnyLocale, role: MainRole | AdminRole) =>
  translate(locale, 'refused.role', { role: aRole(locale, role) });
export const refusalWord = (locale: AnyLocale, reason: RefusalReason) => word(locale, `refusal.${reason}`);

export const effectWord = (locale: AnyLocale, effect: Effect) => word(locale, `effect.${effect}`);
export const releaseWord = (locale: AnyLocale, release: Release) => word(locale, `release.${release}`);
export const neverReasonWord = (locale: AnyLocale, reason: NeverReason) =>
  word(locale, `never_reason.${reason}`);

/** The name of a screen, as the menu, the crumbs, a tab and a link to it say it. */
export const screenName = (locale: AnyLocale, screen: WordedScreen) => word(locale, `screen.${screen}`);
export const menuGroupName = (locale: AnyLocale, group: MenuGroup) => word(locale, `menu.${group}`);
export const phoneTabName = (locale: AnyLocale, tab: PhoneTab) => word(locale, `phone_tab.${tab}`);

export const heldWord = (locale: AnyLocale, reason: HeldReason) => word(locale, `held.${reason}`);
/** A mark in words, for whoever does not see it. `what` is the label of its anchor, and `n` its number. */
export const markWord = (locale: AnyLocale, kind: MarkKind, values: { what: string; n?: number }) =>
  translate(locale, `mark.${kind}` as 'mark.step', { n: 1, ...values });

/** What stands in the place of a number that is not there. Never 0, and never an estimate. */
export const gapWord = (locale: AnyLocale, gap: NumberGap) => word(locale, `gap.${gap}`);
/** A value that the source withholds because it is small: "under 5". */
export const withheldWord = (locale: AnyLocale, count: number) => translate(locale, 'gap.under', { count });
export const windowWord = (locale: AnyLocale, window: WindowKey) => word(locale, `window.${window}`);

export const stateWord = <Machine extends StateMachineName>(
  locale: AnyLocale,
  machine: Machine,
  state: StateOf<Machine>,
) => word(locale, `state.${machine}.${state}`);

/**
 * The phrases that are the same in the app, on the phone, in a push and in an email (17 section 4.1). Those
 * with a date take it as the formatter writes it.
 */
export const designPhrases = (locale: AnyLocale) => ({
  runsAloneUntil: (date: string) => translate(locale, 'phrase.runs_alone_until', { date }),
  firstStop: (date: string) => translate(locale, 'phrase.first_stop', { date }),
  leaveItUntil: (date: string) => translate(locale, 'phrase.leave_it_until', { date }),
  wentOutByItself: translate(locale, 'phrase.went_out_by_itself'),
  heldForYou: translate(locale, 'phrase.held_for_you'),
  decidedWithoutYou: translate(locale, 'phrase.decided_without_you'),
  postsAsYou: translate(locale, 'phrase.posts_as_you'),
  wouldMoveFaster: translate(locale, 'phrase.would_move_faster'),
  postByHand: translate(locale, 'phrase.post_by_hand'),
});
