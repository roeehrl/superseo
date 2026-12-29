/**
 * The words of the engine: what a page says of an answer, a refusal, a session and a form, on every screen of both
 * apps. Chapter 18a section 5 gives the sentences that it fixes. Each is a message of @superseo/i18n, with its
 * places and plural forms checked, and they stand in one file so that a catalog can take them over as they are.
 */
import {
  type AnyLocale,
  createFormatter,
  type Formatter,
  formatMessage,
  type Message,
  type Params,
  pseudoLocale,
  pseudoMessage,
} from '@superseo/i18n';

export const engineWords = {
  // What an act answered
  'answer.working': 'Working…',
  'answer.done': 'Done',
  'answer.undo': 'Undo',
  'answer.undone': 'Undone. It waits for a person again.',
  'answer.close': 'Close',
  'answer.cancel': 'Cancel',
  'answer.confirm_costs': 'It costs {cost}.',
  'answer.waits': 'Waits for approval',
  'answer.waits_until': 'Nothing goes out before a person says yes. The request ends {at}.',
  'answer.open_request': 'Open the request',
  'answer.released': 'Goes out by itself under a standing approval',
  'answer.released_named': 'Goes out by itself under {name}',
  'answer.leaves_at': 'It leaves {at}.',
  'answer.open_standing': 'Open the standing approval',
  'answer.stop_it': 'Stop it',
  'answer.stopped': 'Stopped. It does not leave.',

  // Why not
  'refused.role': 'Needs {role}',
  'refused.role_title': 'Your role does not open this',
  'refused.role_about': '{screen} needs {role}. You are {mine}.',
  'refused.role_who': 'Who can change that: {names}.',
  'refused.hidden': 'Hidden at your level. Shown from {level}. Ask SuperSEO support.',
  'refused.try_at': 'Try again {at}.',
  'refused.changed': 'It changed in the meantime. This is how it is now.',
  'refused.expired': 'Your session is over. Sign in again.',
  'refused.not_found': 'Not found',
  'refused.no_reason': 'The server refused it and gave no reason.',
  'refused.next': 'Go there',
  'refused.view_as': '"View as" only reads',

  // No answer
  'fault.title': 'Could not reach SuperSEO',
  'fault.about': 'What you did may have arrived. Trying again does it once at most.',
  'fault.read': 'Could not refresh. This is from {at}.',
  'fault.request': 'Request {id}',
  'fault.retry': 'Retry',
  'fault.offline': 'No connection',
  'fault.offline_title': 'You are offline. This is from {at}.',
  'fault.offline_about': 'Nothing can be changed until the connection is back.',
  'fault.screen': 'This page could not be opened',
  'fault.not_live': 'Not live, last read {at}',
  'fault.config': 'This deployment does not say where its server is.',

  // Lists and forms
  'list.new': { one: '{count} new', other: '{count} new' },
  'list.more': 'Show more',
  'list.part': 'Part {n} of {of}. {narrow}',
  'form.needed': 'Fill this in',
  'form.too_short': 'At least {count}',
  'form.too_long': 'At most {count}',
  'form.too_short_text': { one: 'At least {count} character', other: 'At least {count} characters' },
  'form.too_long_text': { one: 'At most {count} character', other: 'At most {count} characters' },
  'form.too_few': { one: 'Choose at least {count}', other: 'Choose at least {count}' },
  'form.too_many': { one: 'Choose at most {count}', other: 'Choose at most {count}' },
  'form.wrong': 'This does not fit',
  'form.email': 'This is no email address',
  'form.address': 'This is no web address',
  'form.unknown': 'The server does not take this',
  'form.changed': 'Changed while you were editing',
  'form.changed_by': '{name} changed this while you were editing',
  'form.changed_about': 'It was saved after you opened it. Your text is as you left it.',
  'form.theirs': 'Now',
  'form.yours': 'Yours',
  'form.take_theirs': 'Take theirs',
  'form.keep_mine': 'Keep mine',
  'form.leave': 'Leave without saving?',
  'form.leave_about': 'What you changed here is not saved.',
  'form.leave_yes': 'Leave without saving',
  'form.leave_no': 'Stay here',

  // The page itself
  'page.opening': 'Opening',
  'page.wrong_params': 'The address had a value that this page does not know: {names}. It shows the default.',
  'page.unbuilt': 'Not in this build',
  'page.unbuilt_about': '{screen} is part of the design and has no page in this build.',
  'page.home': 'Go to the start',
  'page.switched': 'You are now in {organization}',
  'page.signed_out_here':
    'Signed out on this phone. SuperSEO could not be reached, so end the session under You on another device too.',

  // A phone
  'phone.unlock': 'Unlock to approve this',
  'phone.no_lock':
    'This phone has no screen lock, so it cannot prove that it is you. Set one, or approve in a browser.',
  'phone.channel_stop': 'Stops',
  'phone.channel_needs_you': 'Needs you',

  // Roles, as a sentence needs them
  'role.viewer': 'a viewer',
  'role.member': 'a member',
  'role.admin': 'an admin',
  'role.owner': 'the owner',
  'role.support': 'support',
  'role.scoped': 'a scoped admin',
} as const satisfies Readonly<Record<string, Message>>;

type EngineWords = typeof engineWords;
export type EngineWord = keyof EngineWords;
type Values<Key extends EngineWord> =
  Record<never, never> extends Params<EngineWords[Key]> ? [] : [values: Params<EngineWords[Key]>];

export interface Words {
  <Key extends EngineWord>(key: Key, ...values: Values<Key>): string;
  /** "an Admin", for the key of a role of either app. */
  role(key: string): string;
  readonly format: Formatter;
}

export function createWords(locale: AnyLocale, timeZone: string): Words {
  const say = (key: EngineWord, values?: Readonly<Record<string, string | number>>) =>
    formatMessage(
      locale,
      locale === pseudoLocale.key ? pseudoMessage(engineWords[key]) : engineWords[key],
      values,
    );
  const isWord = (key: string): key is EngineWord => Object.hasOwn(engineWords, key);
  return Object.assign(say as Omit<Words, 'role' | 'format'> as Words, {
    role: (key: string) => (isWord(`role.${key}`) ? say(`role.${key}` as EngineWord) : key),
    format: createFormatter(locale, { timeZone }),
  });
}
