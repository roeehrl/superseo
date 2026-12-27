/** Every sentence of the approval page, in English. The other parts of the page hold no text (D55). */
import type { LoginLevel } from '@superseo/api-contract/manifest/access';
import type { Server } from '@superseo/api-contract/ops';
import type { NeverReason } from '@superseo/api-contract/registry';

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

export const words = {
  title: 'A coding agent asks to connect',
  signedInAs: 'Signed in as',
  anAgent: 'a coding agent',
  noName: 'An agent with no name',
  admin: 'ADMIN',
  platform: 'Platform',
  as: (person: string) => `as ${person}`,
  heading: (place: string) => `A coding agent wants to work in ${place} as you.`,
  adminHeading: 'A coding agent wants to work on the admin server as you.',
  lead: (person: string, client: string) =>
    `Whatever it does is done through the same routes as the page, under your role, and recorded as “${person} via ${client}”. You decide how far it may go.`,

  who: 'Who is asking',
  asked: (minutes: number) =>
    minutes < 1 ? 'Asked a moment ago' : `Asked ${plural(minutes, 'minute', 'minutes')} ago`,
  client: 'Client',
  verified: 'verified',
  notVerified: 'not verified',
  nameFromDocument: (host: string) => `the name that ${host} gives for it`,
  nameFromClient: 'the name the client gave for itself',
  returnsTo: 'Returns to',
  thisComputer: 'this computer only',
  anotherSite: (host: string) => `a site: ${host}`,
  registered: 'Registered',
  registeredByDocument: (address: string) => `By its own document, at ${address}`,
  registeredByItself: 'By itself. SuperSEO does not know who made this client.',
  unverifiedWarning:
    'This client is not verified: anyone can give a client any name. Look at the address it returns to, above, before you approve.',
  onlyIfYouStarted: 'Approve only if you just started this from your own coding agent.',

  organization: 'The organization',
  oneEach: 'One for each login',
  yourRole: (role: string) => `You are ${/^[aeio]/.test(role) ? 'an' : 'a'} ${role} here`,
  boundIn: 'bound into the login',
  choose: 'choose',
  boundForGood:
    'The agent cannot name another organization later: it is never a parameter of a tool. In two organizations, you approve twice.',

  howFar: 'How far it may go',
  nothingAbove: 'Nothing above your own role is offered',
  level: { read_only: 'Read only', operate: 'Operate', administer: 'Administer' } satisfies Record<
    LoginLevel,
    string
  >,
  allows: {
    main: {
      read_only:
        'It can look at everything you can: products, plans, drafts, numbers, runs and today’s queue. It changes nothing.',
      operate:
        'It can also do the daily work: register a product, save a draft, record a placement, start a run, ask you for an approval, and propose, pause or end a standing approval.',
      administer:
        'Everything in Operate, and the organization’s settings: the autonomy table, per-site routes, budgets, the observability switch.',
    },
    admin: {
      read_only: 'It can look at everything you can on the admin server. It changes nothing.',
      operate: '',
      administer: 'It can also change what your role may change on the admin server.',
    },
  } satisfies Record<Server, Record<LoginLevel, string>>,
  asksFirst: 'Before anything that deletes, stops work or spends money, it asks you in the conversation.',
  needsYourYes:
    'Anything that goes out in your name needs your yes: for the item, or a standing approval you gave.',
  ownText: 'Text the agent wrote itself always stops at',
  offeredAs: (role: string) => `Offered because you are ${/^[aeio]/.test(role) ? 'an' : 'a'} ${role}.`,
  reaches: (count: number, all: number) => `Reaches ${count} of the ${all} operations`,
  theClientAsked: 'the client asked for this',
  needsFresh: 'You signed in more than 10 minutes ago, so this asks you to sign in again first.',
  daysRenewing: (days: number) => `${days} days, renewing`,
  days: (days: number) => `${days} days`,
  whileInUse: 'renewing while in use',
  hours: (hours: number) => `${hours} hours`,
  thenAgain: 'then you approve again',

  seeItWork: 'You will see it work.',
  seeItWorkMore:
    'While the app is open, a blue bar names the agent and what it is showing you. Stop is always on the bar.',

  deny: 'Deny',
  approve: 'Approve',
  approveAt: (level: string) => `Approve at ${level}`,
  after: (client: string) =>
    `Nothing is typed on this page. After your choice you go back to ${client}, and this tab can be closed.`,
  chooseLevel: 'Choose how far it may go.',

  howLong: 'How long it lasts',
  today: 'Today',
  starts: 'The login starts',
  startsMore: 'It appears on your list of agent logins.',
  whileUsed: (days: number) => `Every ${days} days`,
  renews: 'It renews by itself while it is in use',
  renewsMore: 'Read only and Operate. Left unused for that long, it ends.',
  after8: (hours: number) => `After ${hours} hours`,
  adminEnds: 'It ends, with no renewal',
  administerEnds: 'Administer ends, with no renewal',
  approveAgain: 'You approve again if you still want it.',
  anyTime: 'Any time',
  youEnd: 'You end it',
  endAt: 'On your list of',
  agentLogins: 'agent logins',
  stopsAtOnce: 'It stops at once.',

  never: 'What it can never do',
  atAnyLevel: 'At any level',
  neverBy: {
    main: {
      approval: 'Give an approval, or give, renew or resume a standing approval.',
      secret: 'See or enter a password, a sign-in code or an API key.',
      login: 'Issue a token or approve another agent’s login.',
      member: 'Invite or remove a member, or change a role.',
      runner: 'Enrol a runner.',
      handoff: 'Type in a browser hand-off.',
      credential: 'Connect an account, or give a connection more permissions.',
      alone: 'Let the platform post, or enter sign-in codes, as you on a site.',
      guard: 'Resume a mailbox that paused itself, or lift a do-not-contact entry.',
      page: 'Answer for the page in front of you, or undo your Stop.',
    },
    admin: {
      approval: 'Give or refuse the platform owner’s approval.',
      credential: 'Set a model provider’s key or a connector’s credential.',
      login: 'Approve another agent’s login.',
      member: 'Invite or remove one of the team, or change a role.',
      viewas: 'Start “View as”, or turn on writing in it.',
      page: 'Answer for the page in front of you, or undo your Stop.',
    },
  } satisfies Record<Server, Partial<Record<NeverReason, string>>>,

  holds: 'What it will hold',
  holdsToken: (place: string) => `A token for this server and ${place}, and nothing else.`,
  holdsAdminToken: 'A token for the admin server, and nothing else.',
  holdsMore: 'Not your password, not your session, and not a key of any account you connected.',

  otherAccount: 'Not you? Use another account',
  notFramed: 'This page cannot be shown inside another page',

  noOrganization: 'You belong to no organization here',
  noOrganizationMore:
    'So there is nothing this agent could work in, and nothing you can approve. An owner invites you to their organization. Then start again from the agent.',
  back: (client: string) => `Go back to ${client}`,

  gone: 'This request is out of date',
  goneMore:
    'It was answered already, or it waited longer than 10 minutes. Start again from the agent: it opens this page anew.',
  wrong: 'This sign-in cannot go on',
  wrongMore: 'Nothing was granted. Start again from the agent, or tell whoever makes it what stands here.',
  tooMany: 'Too many requests',
  tooManyMore: 'Too many sign-ins were started from this network. Wait a minute, then try again.',
  notFromHere: 'This answer did not come from the approval page, so nothing was granted.',
  unanswered: 'The page sent no choice, so nothing was granted.',
} as const;
