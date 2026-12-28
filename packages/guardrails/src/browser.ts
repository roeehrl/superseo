/**
 * What the broker, the fetcher and `browser.act` ask before each step. Chapter 23 section 14 and 24 section
 * 10. Every question is a plain function of what the caller holds, and an address that cannot be read is
 * refused.
 */
import { BlockList, isIP } from 'node:net';
import type { BrowserRule } from './shapes.ts';
import { fold } from './text/fold.ts';

export type Answer = { readonly ok: true } | { readonly ok: false; readonly reason: string };
const yes: Answer = { ok: true };
const no = (reason: string): Answer => ({ ok: false, reason });

/* ------------------------------------------------------------------------------------- addresses */

/** Private, local, shared, reserved and multicast networks. A public site has none of these addresses. */
const closed = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  closed.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  // A v4 address inside a v6 one is read as v4 below. These forms reach one through a gateway.
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const)
  closed.addSubnet(network, prefix, 'ipv6');

/** An address of a private, local or reserved network, or no address at all. For what a name resolved to, too. */
export function isClosedAddress(address: string): boolean {
  const plain = address.replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  const family = isIP(plain);
  if (family === 0) return true;
  if (family === 4) return closed.check(plain, 'ipv4');
  const inner = innerV4(plain);
  return inner === null ? closed.check(plain, 'ipv6') : closed.check(inner, 'ipv4');
}

/** The v4 address inside `::ffff:a.b.c.d`, also in its hexadecimal form. */
function innerV4(address: string): string | null {
  const plain = new URL(`http://[${address}]/`).hostname.slice(1, -1);
  const mapped = /^::(?:ffff:(?:0:)?)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(plain);
  if (mapped === null) return null;
  const [high, low] = [Number.parseInt(mapped[1] ?? '0', 16), Number.parseInt(mapped[2] ?? '0', 16)];
  return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

const localNames =
  /(?:^|\.)(?:localhost|local|localdomain|internal|intranet|lan|home|corp|home\.arpa|test|invalid|onion)$/;

/** Webmail, which no session opens whatever a list says: each host, and all that stand under it. */
const webmailHosts = [
  'mail.google.com',
  'gmail.com',
  'googlemail.com',
  'inbox.google.com',
  'outlook.com',
  'outlook.live.com',
  'outlook.office.com',
  'outlook.office365.com',
  'hotmail.com',
  'mail.yahoo.com',
  'mail.aol.com',
  'icloud.com',
  'zohomail.com',
  'zohomail.eu',
  'fastmail.com',
  'fastmail.fm',
  'gmx.com',
  'gmx.net',
  'gmx.de',
  'gmx.at',
  'gmx.ch',
  'web.de',
  'mail.com',
  'account.proton.me',
  'app.tuta.com',
  'app.hey.com',
  'app.frontapp.com',
  'app.shortwave.com',
  'app.mailbox.org',
  'mail.ru',
];
/** Labels that name a mail reader wherever they stand: "mail.yahoo.co.jp", "eu.mail.zoho.in", "outlook.office365.us". */
const mailLabels = new Set(['mail', 'webmail', 'outlook', 'owa', 'roundcube', 'squirrelmail', 'zimbra']);
/** Archives of public mailing lists, which anyone reads without an account. */
const listArchives = [
  'mail.python.org',
  'mail.mozilla.org',
  'mail.gnome.org',
  'mail.kde.org',
  'mail.haskell.org',
  'mail.openjdk.org',
  'mail.scipy.org',
  'mail.coreboot.org',
  'mail.ietf.org',
  'mail-archive.com',
];
const isWebmailName = (host: string): boolean =>
  !listArchives.some((archive) => host === archive) &&
  host
    .split('.')
    .slice(0, -1)
    .some((label) => mailLabels.has(label));

const isAt = (host: string, listed: string): boolean => host === listed || host.endsWith(`.${listed}`);

export interface AddressRules {
  /** What the engine set for the task: hosts, with `*.` in front where their subdomains belong to it. */
  readonly hosts: readonly string[];
  /** The platform's own hosts, which nothing opens. */
  readonly platform_hosts: readonly string[];
}

/** A host as the list means it: the host itself, with or without `www.`, or any below `*.`. */
export function isListed(host: string, hosts: readonly string[]): boolean {
  const plain = host.replace(/^www\./, '');
  return hosts.some((entry) => {
    const listed = entry.trim().toLowerCase().replace(/\.$/, '');
    if (listed.startsWith('*.')) return host.endsWith(listed.slice(1)) || host === listed.slice(2);
    return listed.replace(/^www\./, '') === plain;
  });
}

/** What no task may open, whatever its list says. */
export function neverOpened(address: string, platformHosts: readonly string[]): Answer {
  const url = URL.parse(address);
  if (url === null) return no('This address cannot be read');
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    return no(
      `A ${url.protocol} address is never opened: local files and the browser's own pages are closed`,
    );
  if (url.username !== '' || url.password !== '')
    return no('An address that carries a sign-in is never opened');
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[') || isIP(host) !== 0)
    return isClosedAddress(host)
      ? no('Private, local and reserved network addresses are never opened')
      : no('A bare network address is never opened: a task names a site');
  if (localNames.test(host) || !host.includes('.')) return no('Names of a local network are never opened');
  if (platformHosts.some((own) => isAt(host, own.toLowerCase())))
    return no("The platform's own addresses are never opened");
  if (webmailHosts.some((mail) => isAt(host, mail)) || isWebmailName(host))
    return no('Webmail is never opened');
  return yes;
}

export const requestKinds = ['navigation', 'redirect', 'frame', 'popup', 'new_tab'] as const;
export type RequestKind = (typeof requestKinds)[number];

/** Whether a session may go there. The same for a redirect, a frame, a new tab and a pop-up. */
export function mayOpen(address: string, rules: AddressRules, kind: RequestKind = 'navigation'): Answer {
  const never = neverOpened(address, rules.platform_hosts);
  if (!never.ok) return never;
  const host = new URL(address).hostname.toLowerCase().replace(/\.$/, '');
  if (isListed(host, rules.hosts)) return yes;
  const what = {
    navigation: 'page',
    redirect: 'redirect',
    frame: 'frame',
    popup: 'pop-up',
    new_tab: 'new tab',
  }[kind];
  return no(`This ${what} goes to ${host}, which is not on the list of this task`);
}

/** The list of a task: the place's own hosts, what its browser rule adds, and the addresses the task names. */
export function hostsForTask(given: {
  venue_hosts: readonly string[];
  rule: Pick<BrowserRule, 'hosts'>;
  addresses: readonly string[];
}): string[] {
  const named = given.addresses
    .map((address) => URL.parse(address)?.hostname.toLowerCase())
    .filter((host) => host != null);
  return [
    ...new Set([...given.venue_hosts, ...given.rule.hosts, ...named].map((host) => host.toLowerCase())),
  ];
}

/** The runner's own file of sites: a pass that names another is refused, whoever signed it. */
export const outsideRunnerList = (hosts: readonly string[], runnerList: readonly string[]): string[] =>
  hosts.filter((host) => !isListed(host.replace(/^\*\./, ''), runnerList));

/* ----------------------------------------------------------------------------------------- reading */

export interface PageField {
  readonly name: string | null;
  readonly label: string | null;
  readonly type: string | null;
  readonly autocomplete: string | null;
  readonly characters_most?: number | null;
}

export type ReadStep =
  | { readonly kind: 'open' | 'follow_link'; readonly address: string }
  | { readonly kind: 'scroll' | 'expand' | 'change_tab' | 'look' }
  | { readonly kind: 'type'; readonly field: PageField }
  | { readonly kind: 'press'; readonly field: PageField | null };

const isNamedField = (field: PageField, names: readonly string[]): boolean =>
  [field.name, field.label].some((own) => own !== null && names.some((name) => fold(name) === fold(own)));

/** `browser.read`: no typing and no pressing, but in the search and filter fields that the place's rule names. */
export function mayRead(
  step: ReadStep,
  rules: AddressRules,
  rule: Pick<BrowserRule, 'search_fields'>,
): Answer {
  if (step.kind === 'open' || step.kind === 'follow_link') return mayOpen(step.address, rules);
  if (step.kind !== 'type' && step.kind !== 'press') return yes;
  if (step.field !== null && isCodeField(step.field))
    return no('A field for a one-time code is never typed into');
  if (step.field !== null && isNamedField(step.field, rule.search_fields)) return yes;
  return no(
    step.kind === 'type'
      ? 'A read types only in the search and filter fields that the rule of the place names'
      : 'A read presses no button',
  );
}

const hour = 3_600_000;

/** When the next read of this place may start, by the rate that its rule states. */
export function nextRead(
  reads: readonly Date[],
  rule: Pick<BrowserRule, 'reads_per_hour_most'>,
  now: Date,
): Date {
  if (rule.reads_per_hour_most === null) return now;
  const recent = reads
    .filter((at) => at.getTime() > now.getTime() - hour && at <= now)
    .sort((a, b) => b.getTime() - a.getTime());
  const oldest = recent[rule.reads_per_hour_most - 1];
  return oldest === undefined ? now : new Date(oldest.getTime() + hour);
}

/* ----------------------------------------------------------------------------------------- writing */

export interface SessionScope {
  /** The session carries an account's profile. */
  readonly carries_profile: boolean;
  /** `browser_profiles.signed_in_origins`. */
  readonly signed_in_origins: readonly string[];
}

const originOf = (address: string): string | null => {
  const origin = URL.parse(address)?.origin;
  return origin === undefined || origin === 'null' ? null : origin;
};

/** Whether the page is inside the web app of the user that the profile is signed in to (D26). */
export function isInSignedInScope(
  page: string,
  { carries_profile, signed_in_origins }: SessionScope,
): boolean {
  if (!carries_profile) return false;
  const origin = originOf(page);
  // A page whose origin cannot be read is taken for the stricter case.
  return origin === null || signed_in_origins.some((one) => originOf(one) === origin);
}

/** The release that `browser.act` needs here. An admin can make the outer one stricter (D26, D47). */
export const releaseOfWrite = (
  page: string,
  scope: SessionScope,
  settings: { outside_waits_for_person: boolean } = { outside_waits_for_person: false },
): 'person' | 'confirm' =>
  isInSignedInScope(page, scope) || settings.outside_waits_for_person ? 'person' : 'confirm';

/** What a person or a standing approval released: the address, each field with its value, and the control. */
export interface ApprovedWrite {
  readonly address: string;
  readonly fields: readonly { readonly name: string; readonly value: string }[];
  readonly control: string;
}

export type WriteStep =
  | { readonly kind: 'type'; readonly page: string; readonly field: PageField; readonly value: string }
  | { readonly kind: 'press'; readonly page: string; readonly control: string };

/** The same page: the order of a query and a fragment change nothing, and everything else does. */
function samePage(a: string, b: string): boolean {
  const [one, other] = [URL.parse(a), URL.parse(b)];
  if (one === null || other === null) return false;
  const query = (url: URL) =>
    [...url.searchParams]
      .map(([name, value]) => `${name}=${value}`)
      .sort()
      .join('&');
  const path = (url: URL) => url.pathname.replace(/\/+$/, '');
  return one.origin === other.origin && path(one) === path(other) && query(one) === query(other);
}

/**
 * The broker compares every step with the released row. `typed` holds the names of the fields that were
 * filled, so the control is pressed only when all of them stand on the page. What is not in the payload is
 * refused and becomes a hand-off.
 */
export function mayWrite(
  step: WriteStep,
  approved: ApprovedWrite,
  given: {
    rule: Pick<BrowserRule, 'may_write'>;
    typed: readonly string[];
    person_attached: boolean;
    pressed: boolean;
  },
): Answer & { readonly hand_off?: boolean } {
  const refuse = (reason: string) => ({ ...no(reason), hand_off: true });
  if (!given.rule.may_write) return refuse('The rule of this place allows no write by the browser');
  if (given.person_attached) return no('A person holds the keyboard, so nothing is typed');
  if (given.pressed) return refuse('The released action was done already, and it is done once');
  if (!samePage(step.page, approved.address))
    return refuse(`This page is not the released address ${approved.address}`);
  if (step.kind === 'type') {
    if (isCodeField(step.field)) return refuse('A field for a one-time code is never typed into by an agent');
    const entry = approved.fields.find(({ name }) => isNamedField(step.field, [name]));
    if (entry === undefined)
      return refuse(`The field "${step.field.label ?? step.field.name ?? ''}" is not in what was released`);
    // To the character: what a person released is what is typed.
    return entry.value === step.value ? yes : refuse(`The value for "${entry.name}" is not the released one`);
  }
  if (fold(step.control) !== fold(approved.control))
    return refuse(`The control "${step.control}" is not the released one, "${approved.control}"`);
  const missing = approved.fields.find(({ name }) => !given.typed.some((one) => fold(one) === fold(name)));
  return missing === undefined ? yes : refuse(`"${missing.name}" is not filled in yet`);
}

/** A prompt typed into an engine while signed in is checked against the set that was released once. */
export const isReleasedPrompt = (
  prompt: { text: string; engine: string },
  released: { prompts: readonly string[]; engines: readonly string[] },
): Answer =>
  released.engines.includes(prompt.engine) && released.prompts.includes(prompt.text)
    ? yes
    : no('This prompt, or this engine, is not in the released set');

/** Codes that are no sign-in: each is a word before or behind "code", or grown together with it. */
const plainCode =
  'promo(?:tional|tion|cional)?|discount|coupon|voucher|gift|referral|invite|invitation|affiliate|postal|post|zip|country|calling|dial(?:l?ing)?|area|region|source|language|currency|color|colour|bar|qr|error|status|product|item|tax|sort|swift|embed|gutschein|rabatt|aktions|lander|quell|einladungs|reduction|parrainage|pays|descuento|pais|fuente|sconto|sorgente|desconto|convite|cupom';
const notSignIn = new RegExp(
  [
    `\\b(?:${plainCode})\\s*(?:codes?|kode)\\b`,
    `\\b(?:codes?|codigo|codice)\\s+(?:(?:de|di|do|da|del|du)\\s+)?(?:${plainCode}|postale|promozionale)\\b`,
    '\\bcode (?:of conduct|snippet|sample|example|block|editor|review)\\b',
    '\\bunicode\\b',
  ].join('|'),
  'g',
);
/** Words for a one-time code or a second factor, also at the end of a grown word: "Bestätigungscode". */
const signInCode =
  /\b(?:otp|totp|hotp|2fa|mfa|(?:two|2|multi|zwei) ?(?:factor|step|faktor|schritt)|[a-z]*codes?|codigos?|codic[ei]|kode|[a-z]*passcode|one time (?:password|passcode)|einmal(?:passwort|kennwort|pin)|mot de passe a usage unique|contrasena de un solo uso|[a-z]*token|m?tan|authenticator)\b|\bpin\b(?! (?:this|it|to|post|board)\b)|\b(?:verifizierung|verifizieren)\b/;

/** A field that asks for a one-time code. No agent types into one, whoever holds the code (D62). */
export function isCodeField({ name, label, autocomplete }: PageField): boolean {
  if (/\bone-time-code\b/i.test(autocomplete ?? '')) return true;
  // What a field says it asks for counts before its type: a page may call its code field a search.
  return [name, label].some((one) => {
    const words = fold((one ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' '));
    return signInCode.test(words.replace(notSignIn, ' '));
  });
}

/* ------------------------------------------------------------------------------ signing in and codes */

/** Whether the broker may fill a vault entry here. The answer never holds the value. */
export function mayFillFromVault(given: {
  page: string;
  entry_origin: string;
  person_attached: boolean;
  /** An admin can turn sign-in by the platform off (D25). */
  platform_sign_in: boolean;
}): Answer {
  if (!given.platform_sign_in) return no('An admin turned sign-in by the platform off');
  if (given.person_attached) return no('Nothing is filled while a person is attached');
  const origin = originOf(given.page);
  if (origin === null || origin !== originOf(given.entry_origin))
    return no('This page is not the site that the entry belongs to');
  return origin.startsWith('https:') ? yes : no('A sign-in is filled over a protected connection only');
}

export type Challenge =
  'captcha' | 'device_approval' | 'passkey' | 'sms_code' | 'authenticator_code' | 'mail_code' | 'unknown';

/** Who passes a challenge. It is never solved and nothing is disguised: what no source covers is a hand-off. */
export function stepForChallenge(
  challenge: Challenge,
  account: {
    code_source: 'none' | 'authenticator' | 'mailbox_rule' | 'both';
    tries: number;
    platform_sign_in: boolean;
    tried?: readonly ('authenticator' | 'mailbox_rule')[];
  },
): 'authenticator' | 'mailbox_rule' | 'hand_off' {
  // Nothing is tried a second time from the same source.
  if (!account.platform_sign_in) return 'hand_off';
  const { code_source: source, tries, tried } = account;
  if (source === 'both') {
    if (tries >= 2) return 'hand_off';
    const candidate =
      challenge === 'authenticator_code'
        ? 'authenticator'
        : challenge === 'mail_code'
          ? 'mailbox_rule'
          : null;
    if (candidate === null) return 'hand_off';
    // Fail closed when the caller does not tell us which source was already tried.
    if (tried === undefined) return tries >= 1 ? 'hand_off' : candidate;
    return tried.includes(candidate) ? 'hand_off' : candidate;
  }
  if (tries >= 1) return 'hand_off';
  if (challenge === 'authenticator_code' && source === 'authenticator') return 'authenticator';
  if (challenge === 'mail_code' && source === 'mailbox_rule') return 'mailbox_rule';
  return 'hand_off';
}

/** The one message that the mailbox rule may read, or null: the newest of the known sender, no older than 10 minutes. */
export function messageWithCode<Message extends { from: string; arrived_at: Date }>(
  messages: readonly Message[],
  given: { code_sender: string | null; asked_at: Date },
): Message | null {
  const sender = given.code_sender?.trim().toLowerCase();
  if (!sender) return null;
  const until = given.asked_at.getTime() + 10 * 60_000;
  const found = messages
    .filter(
      ({ from, arrived_at }) =>
        from.trim().toLowerCase() === sender &&
        arrived_at.getTime() >= given.asked_at.getTime() &&
        arrived_at.getTime() <= until,
    )
    .sort((a, b) => b.arrived_at.getTime() - a.arrived_at.getTime());
  return found[0] ?? null;
}

/* ------------------------------------------------------------------------ fetching without a browser */

export const fetchLimits = {
  bytes_most: 10 * 1024 * 1024,
  seconds_most: 20,
  redirects_most: 5,
  milliseconds_between_requests_to_host: 1000,
} as const;

/**
 * Each hop of `browser.fetch`, with what its name resolved to: the connection is then made to those very
 * addresses, so that the name cannot point elsewhere a moment later.
 */
export function mayFetch(
  address: string,
  given: {
    hosts: 'any' | readonly string[];
    platform_hosts: readonly string[];
    resolved: readonly string[];
    hop: number;
  },
): Answer {
  const never = neverOpened(address, given.platform_hosts);
  if (!never.ok) return never;
  if (given.hop > fetchLimits.redirects_most) return no(`More than ${fetchLimits.redirects_most} redirects`);
  const url = new URL(address);
  if (given.hosts !== 'any' && !isListed(url.hostname.toLowerCase(), given.hosts))
    return no(`${url.hostname} is not among the hosts that this run may fetch`);
  if (given.resolved.length === 0) return no('This name has no address');
  if (given.resolved.some(isClosedAddress)) return no('This name points into a private or local network');
  return yes;
}

const textTypes =
  /^(?:text\/|application\/(?:(?:[\w.-]+\+)?(?:json|xml)|javascript|ecmascript|x-ndjson|ld\+json|rss\+xml|atom\+xml|xhtml\+xml|yaml|toml)(?:;|$))/i;

export function mayKeepAnswer(answer: {
  content_type: string | null;
  bytes: number;
  seconds: number;
}): Answer {
  if (answer.content_type === null || !textTypes.test(answer.content_type.trim()))
    return no('Only text is read');
  if (answer.bytes > fetchLimits.bytes_most) return no('The page is larger than 10 MB');
  if (answer.seconds > fetchLimits.seconds_most) return no('The page took longer than 20 seconds');
  return yes;
}

export const nextFetch = (lastToHost: Date | null, now: Date): Date =>
  lastToHost === null
    ? now
    : new Date(
        Math.max(now.getTime(), lastToHost.getTime() + fetchLimits.milliseconds_between_requests_to_host),
      );
