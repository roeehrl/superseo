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
import type { Urgency } from '@superseo/api-contract/primitives';
import type { EnglishCatalog, MessageKey } from './catalog/index.ts';
import type { Locale } from './locales.ts';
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

/** Every word of a family is a message with no places. */
const word = (locale: Locale, key: string): string => translate(locale, key as KeysOf<'role'>);

export const roleWord = (locale: Locale, role: MainRole) => word(locale, `role.${role}`);
export const staffRoleWord = (locale: Locale, role: AdminRole) => word(locale, `staff_role.${role}`);
export const levelWord = (locale: Locale, level: LoginLevel) => word(locale, `level.${level}`);
export const urgencyWord = (locale: Locale, urgency: Urgency) => word(locale, `urgency.${urgency}`);
export const textTierWord = (locale: Locale, tier: TextTier) => word(locale, `text_tier.${tier}`);
export const routeWord = (locale: Locale, route: PostingRoute) => word(locale, `route.${route}`);
export const checkWord = (locale: Locale, check: GuardrailCheckKey) => word(locale, `check.${check}`);
export const replyKindWord = (locale: Locale, kind: ReplyKind) => word(locale, `reply_kind.${kind}`);
export const showingWord = (locale: Locale, level: ShowingLevel) => word(locale, `showing.${level}`);
export const observabilityWord = (locale: Locale, level: ObservabilityLevel) =>
  word(locale, `observability.${level}`);
export const modeWord = (locale: Locale, mode: AppMode) => word(locale, `mode.${mode}`);

export const stateWord = <Machine extends StateMachineName>(
  locale: Locale,
  machine: Machine,
  state: StateOf<Machine>,
) => word(locale, `state.${machine}.${state}`);

/**
 * The phrases that are the same in the app, on the phone, in a push and in an email (17 section 4.1). Those
 * with a date take it as the formatter writes it.
 */
export const designPhrases = (locale: Locale) => ({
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
