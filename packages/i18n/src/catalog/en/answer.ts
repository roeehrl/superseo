/**
 * What a page says about an answer, a refusal, a session and a form, whatever the operation: chapter 20 section
 * 2, chapter 18a section 5. The sentence of a refusal, what would happen and what to do next come from the server,
 * in `would` and `next`.
 */
import type { Message } from '../../message.ts';

export const answer = {
  // What an act answered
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

  // A phone
  'phone.unlock': 'Unlock to approve this',
  'phone.no_lock':
    'This phone has no screen lock, so it cannot prove that it is you. Set one, or approve in a browser.',
  'phone.channel_stop': 'Stops',
  'phone.channel_needs_you': 'Needs you',

  // The kind of a refusal, over the server's own sentence
  'refusal.level': 'This login may not do that',
  'refusal.role': 'Your role may not do that',
  'refusal.never': 'Only a person does this, on its own screen',
  'refusal.not_found': 'Not found',
  'refusal.invalid': 'This does not fit yet',
  'refusal.state': 'It has changed',
  'refusal.guardrail': 'A check stopped this',
  'refusal.limit': 'A limit is reached',
  'refusal.budget': 'The budget is spent',
  'refusal.switch': 'This is paused',
  'refusal.scope': 'This belongs to another product',
  'refusal.expired': 'This is past its time',

  // Roles, as a sentence needs them: "Needs an admin", "You are a viewer"
  'a_role.viewer': 'a viewer',
  'a_role.member': 'a member',
  'a_role.admin': 'an admin',
  'a_role.owner': 'the owner',
  'a_role.support': 'support',
  'a_role.scoped': 'a scoped admin',

  // Beside what was done
  'answer.done_before': 'This was done before. It was not done twice.',
  'answer.undo_until': 'You can undo this until {when}.',

  // Beside what was read
  'answer.hidden': 'Hidden at your level: {level}. Shown from {needed}.',
  'answer.provider_failed': '{provider} did not answer {when}.',
  'answer.provider_open': 'Open the connection',
  'answer.outside_origin': 'From {from}, read {when}',
  'answer.outside_leaves': 'This opens {host}, which is not part of SuperSEO.',
  'answer.outside_open': 'Open {host}',

  // A request that changed while it was open (18a section 6)
  'request.changed':
    'The request changed while it was open. This is what it says now: read it before your yes.',
  'request.withdrawn': 'The request was withdrawn. Nothing went out.',
  'request.expired': 'The request expired. Nothing went out.',
  'request.newer': '{who} saved a newer version. This request still sends the one shown here.',

  // A sign-in of the last minutes, before what needs one (24 section 4)
  'answer.fresh_title': 'Sign in again',
  'answer.fresh_about':
    'This needs a sign-in of the last {minutes} minutes. You come back to this page afterwards.',

  // Rows that are chosen, values that are shown once, and an address that asks for a tab a product has not
  'form.shown_once': 'This is shown once. Copy it now.',
  'page.no_tab': '{product} has no {tab}. This is its overview.',
  'page.missing': 'There is no page at this address.',
} as const satisfies Record<string, Message>;
