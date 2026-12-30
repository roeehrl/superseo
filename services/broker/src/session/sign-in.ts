/**
 * Signing in from the vault, and the one-time code behind it (24 sections 10 and 10.1). The broker types both by
 * itself as key presses, on a page of the entry's own origin, while nothing is filmed and no person is attached.
 * Neither ever is in a message, a log, a line of the action log or an error. Whatever it cannot do by the rule is
 * a hand-off.
 */
import { authenticatorCode, readAuthenticatorSecret } from '@superseo/api/secrets/broker';
import { readSignIn, type SignInSecret, sessionLimits } from '@superseo/browser-protocol';
import { mayFillFromVault } from '@superseo/guardrails/browser';
import { controlsOfPage, selectAllOf, signInChoicesOfPage, valueIn } from '../page/in-page.ts';
import { type FieldOnPage, hostOf } from '../page/page.ts';
import { codeFieldsOf, detailOfWall, type Wall } from '../page/wall.ts';
import type { NodeRef } from '../page/world.ts';
import type { Desk, HandOff } from './desk.ts';

const signInControl =
  /^(?:log ?in|sign ?in|log ?on|anmelden|einloggen|se connecter|connexion|iniciar sesi[oó]n|accedi|entrar)$/i;

const handOff = (reason: HandOff['reason'], detail: string, origin: string | null): HandOff => ({
  reason,
  detail,
  origin,
});

/** The control that a signed-out page shows, or null. */
export async function signInControlOn(desk: Desk): Promise<NodeRef | null> {
  const [main] = await desk.page.frames();
  if (main === undefined) return null;
  const { session, frame } = main;
  const controls = await desk.page.world.find({ session, frame }, controlsOfPage);
  return controls.find(({ facts }) => signInControl.test(facts.label) && !facts.is_closed)?.ref ?? null;
}

/** What a wall that no rule passes becomes. */
export const handOffOfWall = (desk: Desk, wall: Exclude<Wall, 'consent'>): HandOff =>
  handOff(
    wall === 'code' ? 'code_without_source' : wall,
    detailOfWall(wall, hostOf(desk.page.url)),
    desk.page.origin,
  );

/** Empties the field and types into it. Nothing says what was typed, not even when it fails. */
async function typeSecret(desk: Desk, ref: NodeRef, secret: string): Promise<void> {
  const { hands, page, veil } = desk;
  veil.add(secret);
  try {
    await hands.click(ref);
    await page.world.withNodes([ref], selectAllOf);
    await hands.press('Backspace');
    await hands.type(secret);
  } catch (error) {
    desk.gate();
    throw new Error(`A secret could not be typed: ${error instanceof Error ? error.name : 'failed'}`);
  }
}

const nameWords = /user|e-?mail|login|name|account|phone|benutzer|identifi/i;

/** The field for the name of the account: that beside the password, or the one that a first step asks for. */
function nameFieldOf(fields: readonly FieldOnPage[], password: FieldOnPage | undefined): FieldOnPage | null {
  const texts = fields.filter(
    ({ facts, ref }) =>
      facts.how === 'text' &&
      /^(?:text|email|tel)$/.test(facts.type) &&
      !facts.is_closed &&
      (password === undefined || ref.frame === password.ref.frame),
  );
  const named = texts.find(({ facts }) =>
    nameWords.test(`${facts.name} ${facts.label} ${facts.autocomplete}`),
  );
  return named ?? (password === undefined && texts.length === 1 ? (texts[0] ?? null) : null);
}

const excludedChoice =
  /\b(?:forgot|recover|reset|create (?:an? )?account|sign ?up|register|new account|help|learn more|privacy|terms|cancel|back to|stay signed|remember|don['’]t ask)\b/i;
const authenticatorChoice =
  /\b(?:authenticat(?:or|ion) app|google authenticator|microsoft authenticator|1password|bitwarden|authy|totp|verification code from|code from (?:your |an )?(?:authentication )?app|authenticator)\b/i;
const excludedAuthChoice = /\b(?:sms|text|phone|passkey|security key)\b/i;
const passwordChoice =
  /\b(?:(?:enter|use|type|sign in with|verify with|try) (?:your |a |my )?password|password instead)\b|^password$/i;
const mailboxChoice =
  /\b(?:e-?mail (?:me |a )?code|send (?:a )?code to (?:your )?e-?mail|verification code via e-?mail)\b/i;
const alternateWayChoice =
  /\b(?:try another way|another way|other ways(?: to sign in)?|sign in another way|more options|more ways|other options|use another method|choose another (?:way|method)|different (?:way|method)|verify another way|use a different (?:way|method)|switch (?:verification )?method|trouble signing in|can['’]t use (?:your )?(?:passkey|phone|device))\b/i;

export interface AlternateSignInAvailable {
  readonly authenticator: boolean;
  readonly password: boolean;
  readonly mailbox: boolean;
}

/** Picks the highest-priority alternate verification control on a passkey or chooser screen. */
export function pickAlternateSignInChoice(
  labels: readonly string[],
  available: AlternateSignInAvailable,
  alreadyClicked: ReadonlySet<string>,
): number | null {
  const candidates = labels
    .map((label, index) => ({ label: label.trim(), index }))
    .filter(({ label }) => label !== '' && !alreadyClicked.has(label) && !excludedChoice.test(label));
  const find = (test: (label: string) => boolean) =>
    candidates.find(({ label }) => test(label))?.index ?? null;
  if (available.authenticator) {
    const picked = find((label) => authenticatorChoice.test(label) && !excludedAuthChoice.test(label));
    if (picked !== null) return picked;
  }
  if (available.password) {
    const picked = find(
      (label) => passwordChoice.test(label) && !/\b(?:passkey|reset|forgot)\b/i.test(label),
    );
    if (picked !== null) return picked;
  }
  if (available.mailbox) {
    const picked = find((label) => mailboxChoice.test(label));
    if (picked !== null) return picked;
  }
  if (available.authenticator || available.password || available.mailbox) {
    return find((label) => alternateWayChoice.test(label));
  }
  return null;
}

interface SwitchedWays {
  steps: number;
  readonly clicked: Set<string>;
}

/** Clicks an alternate verification method (e.g. "Try another way" -> Authenticator app) when vault credentials exist. */
async function tryAlternateSignInWay(
  desk: Desk,
  hasTyped: { name: boolean; password: boolean },
  triedCodeSources: ReadonlySet<'authenticator' | 'mailbox_rule'>,
  switched: SwitchedWays,
): Promise<boolean> {
  if (switched.steps >= 4 || !desk.open.sign_in.by_platform) return false;
  const { page, vault, hands, tabs } = desk;
  const { origin } = page;
  const siteEntries = vault.filter((entry) => entry.origin === origin);
  const maySwitch = siteEntries.some(
    (entry) =>
      mayFillFromVault({
        page: page.url,
        entry_origin: entry.origin,
        person_attached: false,
        platform_sign_in: desk.open.sign_in.by_platform,
      }).ok,
  );
  if (!maySwitch) return false;
  const available: AlternateSignInAvailable = {
    authenticator:
      (desk.open.sign_in.code_source === 'authenticator' || desk.open.sign_in.code_source === 'both') &&
      !triedCodeSources.has('authenticator') &&
      siteEntries.some((entry) => entry.kind === 'totp_seed'),
    password: !hasTyped.password && siteEntries.some((entry) => entry.kind === 'password'),
    mailbox:
      (desk.open.sign_in.code_source === 'mailbox_rule' || desk.open.sign_in.code_source === 'both') &&
      !triedCodeSources.has('mailbox_rule') &&
      siteEntries.length > 0,
  };
  if (!available.authenticator && !available.password && !available.mailbox) return false;
  const [main] = await page.frames();
  if (main === undefined) return false;
  const choices = await page.world.find({ session: main.session, frame: main.frame }, signInChoicesOfPage);
  const openChoices = choices.filter(({ facts }) => !facts.is_closed);
  const mark = await page.mark();
  const clickedOnThisPage = new Set<string>();
  for (const { facts } of openChoices) {
    if (switched.clicked.has(`${mark}::${facts.label}`)) clickedOnThisPage.add(facts.label);
  }
  const index = pickAlternateSignInChoice(
    openChoices.map(({ facts }) => facts.label),
    available,
    clickedOnThisPage,
  );
  const chosen = index === null ? undefined : openChoices[index];
  if (chosen === undefined) return false;
  switched.steps += 1;
  switched.clicked.add(`${mark}::${chosen.facts.label}`);
  desk.gate();
  await hands.click(chosen.ref);
  desk.line({ what: 'press', by: 'broker', address: page.url, element: chosen.facts.label });
  await tabs.settle(15_000, desk.signal());
  return true;
}

/** One step of the sign-in: the name, the password, or both where the page has both. */
async function fillSignIn(
  desk: Desk,
  hasTyped: { name: boolean; password: boolean },
): Promise<{ stop: HandOff; isChooser: boolean } | null> {
  const { open, page, vault, link, tabs, hands } = desk;
  const { origin, host } = page;
  const byPerson = (why: string, isChooser = false) => ({
    stop: handOff('sign_in', `${host} asks for a sign-in. ${why}`, origin),
    isChooser,
  });
  if (!open.sign_in.by_platform) return byPerson('Signing in by the platform is turned off.');
  const fields = await page.fields();
  const passwords = fields.filter(({ facts }) => facts.type === 'password' && !facts.is_closed);
  const password = passwords[0];
  const name = nameFieldOf(fields, password);
  const field = password ?? name;
  if (field === null || field === undefined) {
    return byPerson('It has no field that the platform knows.', true);
  }
  // What was refused once is not typed again: some sites lock the account.
  if (password === undefined ? hasTyped.name : hasTyped.password) {
    return byPerson('It did not take the stored sign-in.');
  }
  // Two or more: a new password is asked for, or the old one beside it.
  if (passwords.length > 1) return byPerson('It asks for more than one password.');
  const entry = vault.find((one) => one.kind === 'password' && one.origin === field.origin);
  if (entry === undefined) return byPerson('No password is stored for this site.');
  for (const page_ of [page.url, field.origin]) {
    const may = mayFillFromVault({
      page: page_,
      entry_origin: entry.origin,
      person_attached: false,
      platform_sign_in: open.sign_in.by_platform,
    });
    if (!may.ok) return byPerson(`${may.reason}.`);
  }
  // The box in the form is a person's, and it comes first: nobody is attached while a secret stands in a field.
  const check = await page.checkInTime(desk.signal());
  if (check === 'asks' || check === 'open') {
    return { stop: handOffOfWall(desk, 'captcha'), isChooser: false };
  }
  const { session_id } = open;
  const said = await link.ask('secret_use', { session_id, vault_entry_id: entry.id, origin: entry.origin });
  if (!said.may) return byPerson('The platform may not use the stored password now.');
  await desk.signingIn();
  const hasName = await desk.unseen('vault_fill', async () => {
    let secret: SignInSecret;
    try {
      secret = readSignIn(await entry.open());
    } catch {
      // The reason may name the entry. The person needs to know only that it is of no use.
      throw new Error('The stored password does not open here');
    }
    desk.gate();
    // The page may have gone elsewhere while the platform was asked.
    if (page.origin !== origin) throw new Error('The page changed before the password was typed');
    if (name !== null) {
      if (secret.name !== null) await typeName(desk, name.ref, secret.name);
      else if (password === undefined || name.facts.is_empty) return false;
    }
    if (password !== undefined) await typeSecret(desk, password.ref, secret.password);
    await hands.press('Enter');
    await tabs.settle(15_000, desk.signal());
    return true;
  });
  if (!hasName) return byPerson('It asks for the name of the account, and none is stored with the password.');
  if (password === undefined) hasTyped.name = true;
  else hasTyped.password = true;
  desk.line({ what: 'vault_fill', by: 'broker', address: page.url });
  return null;
}

/** The name is no secret, and the page shows it afterwards. Still nothing says what it is. */
async function typeName(desk: Desk, ref: NodeRef, name: string): Promise<void> {
  const { hands, page } = desk;
  try {
    // The site may remember it, or another account of the same machine.
    if ((await page.world.withNodes([ref], valueIn)) === name) return;
    await hands.click(ref);
    await page.world.withNodes([ref], selectAllOf);
    await hands.press('Backspace');
    await hands.type(name);
  } catch (error) {
    desk.gate();
    throw new Error(`The name could not be typed: ${error instanceof Error ? error.name : 'failed'}`);
  }
}

async function fillCode(
  desk: Desk,
  triedSources: Set<'authenticator' | 'mailbox_rule'>,
): Promise<HandOff | null> {
  const { open, page, link, clock, tabs, vault } = desk;
  const { session_id } = open;
  const asked_at = clock.now().toISOString();
  for (let tries = 0; ; tries += 1) {
    const { origin } = page;
    const refused = (reason: HandOff['reason']) => handOff(reason, detailOfWall('code', page.host), origin);
    if (tries >= sessionLimits.code_tries_most) return refused('code_refused');
    const asks_for = await page.asksFor();
    let from = await link.ask('code_source', { session_id, origin, asks_for, asked_at, tries });
    while (from.from === 'wait') {
      const { again_at } = from;
      from = await desk.waiting(async () => {
        const waits = Math.max(1_000, Date.parse(again_at) - clock.now().getTime());
        await clock.wait(waits, desk.signal());
        desk.gate();
        return link.ask('code_source', { session_id, origin, asks_for, asked_at, tries });
      });
    }
    if (from.from === 'nobody') return refused(from.reason);
    const source = from.from === 'authenticator' ? 'authenticator' : 'mailbox_rule';
    // 19 section 10: a refused code is never tried a second time from the same source.
    if (triedSources.has(source)) return refused('code_refused');
    triedSources.add(source);
    let code: string;
    if (from.from === 'mailbox') {
      // It is good for the site of the account alone, and another page may ask in the same words.
      if (from.origin !== origin) return refused('code_without_source');
      code = desk.mailedCode(from.sealed_code);
    } else {
      const { vault_entry_id } = from;
      const entry = vault.find(({ id, kind }) => id === vault_entry_id && kind === 'totp_seed');
      if (entry === undefined || entry.origin !== origin) return refused('code_without_source');
      const said = await link.ask('secret_use', { session_id, vault_entry_id, origin });
      if (!said.may) return refused('code_without_source');
      const secret = readAuthenticatorSecret(await entry.open());
      code = authenticatorCode(secret, clock.now()).code;
    }
    desk.gate();
    const typed = await desk.unseen('code', async () => {
      const field = await codeField(desk);
      if (field === null || page.origin !== origin || field.origin !== origin) return false;
      await typeSecret(desk, field.ref, code);
      await tabs.settle(3_000, desk.signal());
      // Many pages send it by themselves at the last digit.
      if (page.origin === origin && (await page.wall()) === 'code') {
        await desk.hands.press('Enter');
        await tabs.settle(15_000, desk.signal());
      }
      return true;
    });
    if (!typed) return refused('code_without_source');
    const what = source === 'authenticator' ? 'code_from_authenticator' : 'code_from_mailbox';
    if ((await page.wall()) !== 'code') {
      const at = clock.now().toISOString();
      desk.line({ what, by: 'broker', address: page.url });
      await link.report('code_entered', { session_id, origin, source, at });
      return null;
    }
    desk.line({
      what,
      by: 'broker',
      address: page.url,
      outcome: 'failed',
      reason: 'The page did not take the code',
    });
  }
}

async function codeField({ page }: Desk): Promise<FieldOnPage | null> {
  const fields = await page.fields();
  const codes = codeFieldsOf(fields.map(({ facts }) => facts));
  const found = fields.find(({ facts }) => codes.includes(facts));
  if (found !== undefined) return found;
  // One box for each digit: the page moves on to the next by itself.
  const single = fields.filter(({ facts }) => facts.how === 'text' && facts.characters_most === 1);
  return single[0] ?? null;
}

/**
 * Passes the walls that the rule passes, one behind the other. Null: the page stands open. Anything else is for a
 * person.
 */
export async function passWalls(desk: Desk): Promise<HandOff | null> {
  const hasTyped = { name: false, password: false };
  const triedCodeSources = new Set<'authenticator' | 'mailbox_rule'>();
  const switched: SwitchedWays = { steps: 0, clicked: new Set() };
  for (;;) {
    desk.gate();
    const wall = await desk.page.wall();
    if (wall === null || wall === 'consent') return null;
    if (wall === 'sign_in') {
      const outcome = await fillSignIn(desk, hasTyped);
      if (outcome !== null) {
        if (outcome.isChooser && (await tryAlternateSignInWay(desk, hasTyped, triedCodeSources, switched))) {
          continue;
        }
        return outcome.stop;
      }
    } else if (wall === 'code') {
      const stop = await fillCode(desk, triedCodeSources);
      if (stop !== null) {
        if (
          (stop.reason === 'sms_code' || stop.reason === 'code_without_source') &&
          (await tryAlternateSignInWay(desk, hasTyped, triedCodeSources, switched))
        ) {
          continue;
        }
        return stop;
      }
    } else if (wall === 'passkey' || wall === 'device_approval') {
      if (await tryAlternateSignInWay(desk, hasTyped, triedCodeSources, switched)) continue;
      return handOffOfWall(desk, wall);
    } else return handOffOfWall(desk, wall);
  }
}

/** Brings a page that shows a stranger's view to its sign-in. False: it leads nowhere. */
export async function goToSignIn(desk: Desk, control: NodeRef): Promise<boolean> {
  await desk.hands.click(control);
  await desk.tabs.settle(15_000, desk.signal());
  const wall = await desk.page.wall();
  return wall !== null && wall !== 'consent';
}
