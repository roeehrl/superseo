/**
 * Signing in from the vault, and the one-time code behind it (24 sections 10 and 10.1). The broker types both by
 * itself as key presses, on a page of the entry's own origin, while nothing is filmed and no person is attached.
 * Neither ever is in a message, a log, a line of the action log or an error. Whatever it cannot do by the rule is
 * a hand-off.
 */
import { authenticatorCode, readAuthenticatorSecret } from '@superseo/api/secrets/broker';
import { sessionLimits } from '@superseo/browser-protocol';
import { mayFillFromVault } from '@superseo/guardrails/browser';
import { controlsOfPage, selectAllOf } from '../page/in-page.ts';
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

async function fillPassword(desk: Desk): Promise<HandOff | null> {
  const { open, page, vault, link, tabs } = desk;
  const { origin, host } = page;
  const byPerson = (why: string) => handOff('sign_in', `${host} asks for a sign-in. ${why}`, origin);
  if (!open.sign_in.by_platform) return byPerson('Signing in by the platform is turned off.');
  const fields = await page.fields();
  const passwords = fields.filter(({ facts }) => facts.type === 'password' && !facts.is_closed);
  const field = passwords[0];
  if (field === undefined) return byPerson('It asks for a name first, and the platform has none for it.');
  // Two or more: a new password is asked for, or the old one beside it.
  if (passwords.length > 1) return byPerson('It asks for more than one password.');
  const entry = vault.find((one) => one.kind === 'password' && one.origin === field.origin);
  if (entry === undefined) return byPerson('No password is stored for this site.');
  const name = fields.find(
    ({ facts, ref }) =>
      ref.frame === field.ref.frame &&
      facts.how === 'text' &&
      /^(?:text|email|tel)$/.test(facts.type) &&
      !facts.is_closed &&
      facts.is_empty &&
      /user|e-?mail|login|name|account|phone|benutzer|identifi/i.test(
        `${facts.name} ${facts.label} ${facts.autocomplete}`,
      ),
  );
  if (name !== undefined) return byPerson('It does not remember the name of the account.');
  for (const page_ of [page.url, field.origin]) {
    const may = mayFillFromVault({
      page: page_,
      entry_origin: entry.origin,
      person_attached: false,
      platform_sign_in: open.sign_in.by_platform,
    });
    if (!may.ok) return byPerson(`${may.reason}.`);
  }
  const { session_id } = open;
  const said = await link.ask('secret_use', { session_id, vault_entry_id: entry.id, origin: entry.origin });
  if (!said.may) return byPerson('The platform may not use the stored password now.');
  await desk.unseen('vault_fill', async () => {
    let secret: string;
    try {
      secret = await entry.open();
    } catch {
      // The reason may name the entry. The person needs to know only that it is of no use.
      throw new Error('The stored password does not open here');
    }
    desk.gate();
    // The page may have gone elsewhere while the platform was asked.
    if (page.origin !== origin) throw new Error('The page changed before the password was typed');
    await typeSecret(desk, field.ref, secret);
    await desk.hands.press('Enter');
    await tabs.settle(15_000, desk.signal());
  });
  desk.line({ what: 'vault_fill', by: 'broker', address: page.url });
  return null;
}

async function fillCode(desk: Desk): Promise<HandOff | null> {
  const { open, page, link, clock, tabs, vault } = desk;
  const { session_id } = open;
  let asked_at = clock.now().toISOString();
  let before: string | null = null;
  for (let tries = 0; ; tries += 1) {
    const { origin } = page;
    const refused = (reason: HandOff['reason']) => handOff(reason, detailOfWall('code', page.host), origin);
    if (tries > sessionLimits.code_tries_most) return refused('code_refused');
    const asks_for = await page.asksFor();
    let from = await link.ask('code_source', { session_id, origin, asks_for, asked_at, tries });
    while (from.from === 'wait') {
      const waits = Math.max(1_000, Date.parse(from.again_at) - clock.now().getTime());
      await clock.wait(waits, desk.signal());
      desk.gate();
      from = await link.ask('code_source', { session_id, origin, asks_for, asked_at, tries });
    }
    if (from.from === 'nobody') return refused(from.reason);
    const source = from.from === 'authenticator' ? 'authenticator' : 'mailbox_rule';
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
      let now = authenticatorCode(secret, clock.now());
      if (now.code === before) {
        // The site takes each code once. The next one comes with the next half minute.
        await clock.wait(now.changes_at.getTime() - clock.now().getTime(), desk.signal());
        now = authenticatorCode(secret, clock.now());
      }
      code = now.code;
    }
    desk.gate();
    before = code;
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
    if (source === 'mailbox_rule') asked_at = clock.now().toISOString();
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
  let hasTyped = false;
  for (;;) {
    desk.gate();
    const wall = await desk.page.wall();
    if (wall === null || wall === 'consent') return null;
    if (wall === 'sign_in') {
      // A password that was refused once is not tried again: some sites lock the account.
      if (hasTyped) return handOffOfWall(desk, wall);
      const stop = await fillPassword(desk);
      if (stop !== null) return stop;
      hasTyped = true;
    } else if (wall === 'code') {
      const stop = await fillCode(desk);
      if (stop !== null) return stop;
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
