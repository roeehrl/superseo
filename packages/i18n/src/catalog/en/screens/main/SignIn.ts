/** The pages before a session, in both apps: the sign-in, the link of an email and an invitation. Chapter 18a section 7.1. */
import { screenWords } from '../../../../screen-files.ts';

export default screenWords('SignIn', {
  // What the product is
  'about.eyebrow': 'What this is',
  'about.title': 'Your products get found. Nothing goes out without your yes.',
  'about.text':
    'SuperSEO works on search, AI answers, app stores, GitHub, communities and email outreach. Agents learn each product, plan, listen and draft, and work for days inside what you approved. Nothing leaves in your name without your yes: for the exact text, or once for a scope you set, with an end date.',
  'about.admin_title': 'The platform’s own side of SuperSEO.',
  'about.admin_text':
    'Here the team of the platform looks after its customers, its models and its records. It has a sign-in of its own: a session of the main app is unknown here.',
  'loop.label': 'How the work moves',
  'loop.learn': 'Learn',
  'loop.learn_about': 'The product, from its links',
  'loop.plan': 'Plan',
  'loop.plan_about': 'By product type',
  'loop.draft': 'Draft',
  'loop.draft_about': 'Checked against your facts',
  'loop.approve': 'You approve',
  'loop.approve_about': 'Each text, or once for a scope',
  'loop.out': 'It goes out',
  'loop.out_about': 'By API, browser or your hand',
  'loop.measure': 'Measure',
  'loop.measure_about': 'In 28-day windows',
  'loop.state.done': 'Done by agents',
  'loop.state.now': 'Yours',
  'loop.state.ahead': 'After your yes',
  'loop.state.failed': 'Stopped',

  // Where, sessions, record, status
  'where.title': 'Where',
  'where.text': '{host}, the app of Codonic. Internal.',
  'sessions.title': 'Sessions',
  'sessions.text': 'You stay signed in for {whole}, or until {unused} go by without use.',
  'record.title': 'Record',
  'record.text': 'Every sign-in is written to your organization’s access log.',
  'record.admin': 'Every sign-in is written to the platform’s own records.',
  'status.title': 'Status',
  'status.normal': 'All services normal',
  'status.down': 'Not all services work. A sign-in may fail.',
  'status.away': 'The service does not answer',
  'status.asking': 'Being checked',
  'status.checked': 'Checked {time}',
  'cancel.he': 'ביטול עסקה',
  'cancel.en': 'Cancel a purchase',

  // The form
  'form.title': 'Sign in',
  'form.text': 'Continue with Google, or get a link by email.',
  'form.fresh_title': 'Sign in again',
  'form.fresh_text':
    'What you are about to do needs a sign-in that has just happened. You are signed in as {name}, and you come back to where you were.',
  'form.google': 'Continue with Google',
  'form.google_about': 'We ask Google only who you are: your name and email.',
  'form.or': 'or',
  'form.email': 'Work email',
  'form.email_wrong': 'Type your whole email address.',
  'form.link': 'Email me a sign-in link',
  'form.link_about': 'Works once, for 15 minutes, in the browser that asked for it.',
  'form.link_about_phone': 'Works once, for 15 minutes, on the phone that asked for it.',
  'form.no_account': 'No account? An owner invites you.',
  'form.no_account_help': 'Ask your owner for help',
  'form.no_account_admin': 'Only the platform’s own team has an account here.',

  // The link is sent
  'sent.title': 'The link is on its way',
  'sent.at': 'Sent {time}',
  'sent.text': 'To {email}. Open it in this browser. A link opened anywhere else signs nobody in.',
  'sent.text_phone': 'To {email}. Open it on this phone. A link opened anywhere else signs nobody in.',
  'sent.until': 'It works until {time}.',
  'sent.over': 'The link to {email} is past its time. Send a new one.',
  'sent.again': 'Send again',
  'sent.again_in': 'Send again in {minutes}:{seconds}',
  'sent.other': 'Use another email',

  // A coding agent
  'agent.title': 'Signing in a coding agent?',
  'agent.text': 'It opens its own approval page here. It never sees your sign-in, and you choose its level.',

  // Why a sign-in failed
  'failed.google': 'Google did not sign you in',
  'failed.google_closed': 'You left Google’s page, or did not agree there. Nothing was shared.',
  'failed.google_other': 'Try again, or get a link by email. The reason that Google gave:',
  'failed.google_silent': 'Google gave no reason. Try again, or get a link by email.',
  'failed.tries': 'Too many tries',
  'failed.tries_until': 'Wait {length}. You can try again at {time}.',
  'failed.tries_over': 'You can try again now.',
  'failed.disabled': 'This account is disabled',
  'failed.disabled_about': 'Ask the owner of your organization.',
  'failed.not_staff': 'This address has no place in the admin app',
  'failed.not_staff_about': 'Only the platform’s own team signs in here.',
  'failed.unproven': 'Google cannot show that this address is yours today',
  'failed.unproven_about': 'Google does not run its mailbox. Get a link by email instead.',
  'failed.changed': 'Another Google account signs in with this address here',
  'failed.changed_about': 'Get a link by email instead.',
  'failed.other': 'The sign-in did not work',
  'failed.other_about': 'Try again, or get a link by email.',

  // Signed in, with no place
  'stranger.title': 'An owner invites you',
  'stranger.text':
    'You are signed in as {name}, and you belong to no organization yet. Ask an owner to invite you. If one has already, open the link in the email of the invitation: it leads you in.',
  'stranger.out': 'Sign in as somebody else',

  // The page of a link
  'link.title': 'One press, and you are signed in',
  'link.text': 'You asked for this link by email. It works once, and only in the browser that asked for it.',
  'link.go': 'Sign in',
  'link.elsewhere_title': 'This link does not work in this browser',
  'link.over_title': 'This link no longer works',
  'link.none_title': 'There is no link here',
  'link.none': 'Open the link in the email again, or ask for a new one.',
  'link.new': 'Get a new link',

  // The page of an invitation
  'invitation.title': '{organization} invites you',
  'invitation.title_plain': 'An invitation',
  'invitation.role': 'Your role there',
  'invitation.email': 'For',
  'invitation.until': 'Open until',
  'invitation.as': 'You are signed in as {name}.',
  'invitation.accept': 'Join {organization}',
  'invitation.other': 'Sign in as somebody else',
  'invitation.not_yours': 'This invitation is for another address',
  'invitation.sign_in': 'Sign in with this address first. Then you can accept.',
  'invitation.accepted': 'This invitation was accepted already.',
  'invitation.cancelled': 'This invitation was taken back. Ask an owner for a new one.',
  'invitation.expired': 'This invitation is past its time. Ask an owner for a new one.',
  'invitation.open': 'Open SuperSEO',
  'invitation.none': 'Open the link in the email of the invitation again.',
});
