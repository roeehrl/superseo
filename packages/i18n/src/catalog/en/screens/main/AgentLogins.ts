/** Chapter 18b section 4.1. */
import { screenWords } from '../../../../screen-files.ts';

export default screenWords('AgentLogins', {
  'title.none': 'No coding agent works in {organization} yet.',
  'title.mine': {
    one: 'One coding agent works in {organization} as you.',
    other: '{count} coding agents work in {organization} as you.',
  },
  'title.all': {
    one: 'One coding agent works in {organization}.',
    other: '{count} coding agents work in {organization}.',
  },
  sub: 'An agent reaches what the pages reach, under the same rules. You choose its level, you see every call, and you can end it here.',
  'sub.none':
    'An agent that you connect reaches what these pages reach, under the same rules, and you can end it here.',
  eyebrow: 'Settings',
  connect: 'Connect a coding agent',

  // One login
  'login.of': 'Acts as {name}, {role}',
  'login.of_gone': 'Approved by {name}, who is no longer in the team',
  'login.verified': 'Verified',
  'login.unverified': 'Not verified',
  'login.unverified_about': 'Nobody checked who made this agent. It registered itself and returns to:',
  'login.end': 'End the login',
  'login.end_one': 'End the login of {name}',
  'login.ended': 'The login has ended. The next call of the agent is refused.',
  'login.end_about':
    'Ending stops the login within 10 seconds. The runs it started go on, and its requests stay until you decide them.',
  'login.level': 'Level',
  'login.level_about':
    'It was chosen on the approval page. For another one, end this login and connect again.',
  'login.organization': 'Works in',
  'login.organization_about': 'One organization for each login. No call can name another.',
  'login.approved': 'Approved',
  'login.renewed': 'Renewed last on {day}',
  'login.never_renewed': 'Not renewed yet',
  'login.until': 'Lives until',
  'login.renews': '{time} left. It renews by itself while it is in use.',
  'login.does_not_renew': '{time} left. It does not renew: you approve it again.',
  'login.last_call': 'Last call',
  'login.no_call': 'None yet',
  'login.no_call_about': 'It is connected and has asked for nothing.',
  'login.calls': 'Calls so far',
  'login.calls_about': { one: '{count} was refused', other: '{count} were refused' },
  'login.not_here': 'This login is not here. It was never approved, or it belongs to someone else.',
  'login.over': 'This login is over',
  'others.title': 'Other logins',
  'others.row': '{name}, until {until}',

  // Its calls
  'calls.title': 'Its last calls',
  'calls.none': 'This login has made no call yet.',
  'calls.by_hour': 'Calls by hour',
  'calls.by_hour_says': '{ran} calls ran in the last 24 hours, and {refused} were refused.',
  'calls.ran': 'Ran',
  'calls.refused': 'Refused',
  'calls.hour': 'Hour',
  'calls.source': 'The log of calls',
  'calls.by_effect': 'By effect',
  'calls.no_operation': 'No operation',
  'calls.waiting': 'Waits for a yes',
  'calls.log': 'Open the access log',
  'calls.no_bodies': 'What was asked and answered is not kept.',

  // How much it shows
  'showing.title': 'How much it shows in your page',
  'showing.about.off': 'It works without moving your page.',
  'showing.about.result': 'It opens a page when there is a result to see.',
  'showing.about.checkpoints':
    'It shows the start of each job, every result, the points where something is decided, and what failed.',
  'showing.about.steps': 'It shows each step as it takes it.',
  'showing.yours': 'This is for you, in every organization, and holds from now on.',

  // The three levels
  'levels.title': 'Three levels, chosen by you on the approval page',
  'levels.about.read_only':
    'Looks and never changes: products, plans, drafts, numbers, runs, the queue and the list of operations.',
  'levels.about.operate':
    'Does the daily work with you: saves drafts, records what is live, starts runs and asks for approvals. What needs a yes waits for yours.',
  'levels.about.administer':
    'Also the settings of the organization, such as budgets, connections and what may go out alone. Only an admin or the owner can give it.',
  'levels.count': '{count} of {total} operations',
  'levels.renewing': '{length}, and renews while in use',
  'levels.not_renewing': '{length}, and does not renew',
  'levels.this': 'This login',
  'levels.lower':
    'The lower of two always holds: the level of the login, and your role today. If your role changes, so does what it may do.',

  // What no agent can do
  'never.title': 'What no agent can do, at any level',
  'never.kind': 'Never',
  'never.lines': 'Operations',
  'never.why': 'Why',
  'never.where': 'Where you do it',
  'never.credential': 'Connect an account of a provider',
  'never.credential_why': 'You give the permission on the provider’s own pages, or type the key yourself.',
  'never.secret': 'Type a password of a site',
  'never.secret_why':
    'Only a person types a secret. The agent sees that an entry is there, and never its value.',
  'never.runner': 'Let a machine join',
  'never.runner_why': 'A code that works once gives a machine access to browsers that are signed in.',
  'never.login': 'Let an agent in, or make a token',
  'never.login_why': 'It would let an agent give itself power.',
  'never.member': 'Change who is in the team',
  'never.member_why': 'To invite, to remove or to change a role gives power over the whole organization.',
  'never.handoff': 'Take over a browser',
  'never.handoff_why': 'A code by SMS, a puzzle or a passkey asks for the person.',
  'never.approval': 'Give an approval, or send one back',
  'never.approval_why':
    'Nothing goes out in your name without your yes. An agent can bring you to the request, and cannot press the button.',
  'never.guard': 'Lift what stopped for safety',
  'never.guard_why':
    'A mailbox that paused itself and a contact who said no are a person’s to decide. An agent can pause, and add an entry.',
  'never.alone': 'Let the platform act alone',
  'never.alone_why':
    'To post as you and to enter codes for an account are switches that only a person turns.',
  'never.page': 'Answer for your page',
  'never.page_why': 'An agent that answered for the page could say that you saw what you did not.',
  'never.in_page': 'The bar in your open page',
  'never.all': { one: 'See the one operation', other: 'See all {count} operations' },

  // Connect one
  'connect.section': 'Connect another, or look back',
  'connect.address': 'The address of the server',
  'connect.copy_address': 'Copy the address',
  'connect.line': 'The entry in the settings of your agent',
  'connect.copy_line': 'Copy the entry',
  'connect.no_key':
    'There is no key in it. The agent signs in through your browser, and keeps its own tokens.',
  'connect.steps': 'How it goes',
  'connect.step.add': 'Add the entry',
  'connect.step.add_about': 'In the settings of the agent, on your machine.',
  'connect.step.open': 'Let it make its first call',
  'connect.step.open_about': 'It is refused, and the approval page opens in your browser.',
  'connect.step.choose': 'Choose the organization and a level',
  'connect.step.choose_about': 'Nothing is typed there.',
  'connect.step.here': 'Find it here',
  'connect.step.here_about': 'With every call that it makes.',

  // Those that are over
  'past.title': 'Logins that are over',
  'past.none': 'No login has ended yet.',
  'past.row': '{client}, {level}',
  'past.lived': '{from} to {to}',
  'past.calls': { one: '{count} call', other: '{count} calls' },
  'past.ran_out': 'It ran out by itself.',
  'past.by_person': '{name} ended it.',
  'past.by_admin': '{name}, an admin, ended it.',
  'past.token_reuse':
    'The server ended it: a token that was used already came back, as after a theft. Connect again.',
  'past.code_reuse': 'The server ended it: the code of the approval came back a second time. Connect again.',
  'past.access_removed': 'The person no longer has access to the organization.',

  // Tokens
  'tokens.title': 'API tokens for scripts',
  'tokens.none': 'You have no token. A script needs one, and a coding agent does not.',
  'tokens.new': 'New token',
  'tokens.row': '{level}, until {until}',
  'tokens.used': 'Used last on {at}',
  'tokens.unused': 'Not used yet',
  'tokens.revoke': 'Revoke',
  'tokens.revoke_one': 'Revoke {label}',
  'tokens.revoked': 'The token is revoked. A script that has it is refused from now on.',
  'tokens.hash': 'A token is shown once, when it is made. After that not even we can read it.',
  'tokens.make': 'Make the token',
  'tokens.lead': 'For a script of yours. It acts as you, at this level or at your role, whichever is lower.',
  'tokens.label': 'What it is for',
  'tokens.level': 'What it may do',
  'tokens.days': 'How long it lives',
  'tokens.days_unit': 'days',
  'tokens.days_hint': '1 to {most} days. Using it does not make it live longer.',
  'tokens.made': 'The token "{label}" is made',
  'tokens.value': 'The token',
  'tokens.copy': 'Copy the token',
  'tokens.lost':
    'The token was made and the answer was lost on the way, so its value cannot be shown. Revoke it, and make another.',
  'tokens.done': 'I have copied it',
  'tokens.until': 'It works until {until}.',
});
