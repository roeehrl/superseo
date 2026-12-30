/**
 * What stands in the way of a page: a sign-in, a CAPTCHA, a code, an approval on a phone, a passkey, a consent.
 * It is recognized and reported, and never solved, forwarded or tricked (24 section 10, "Anti-bot challenges").
 */
import type { HandOffReason } from '@superseo/browser-protocol';
import { isCodeField } from '@superseo/guardrails/browser';
import type { FieldFacts, FrameFacts } from './in-page.ts';

export type Wall = 'consent' | 'sign_in' | 'captcha' | 'code' | 'device_approval' | 'passkey';
export type AsksFor = 'authenticator_code' | 'mail_code' | 'sms_code' | 'unknown';

/** Frames of the services that ask whether a person is there. */
const captchaFrames =
  /(?:recaptcha\/(?:api2|enterprise)\/(?:anchor|bframe)|hcaptcha\.com|challenges\.cloudflare\.com|arkoselabs\.com|funcaptcha|captcha-delivery\.com|geetest|friendlycaptcha|mtcaptcha|\bcaptcha\b)/i;
/** The picture puzzle that opens over the page, when the box alone was not enough. */
const puzzleFrames = /recaptcha\/(?:api2|enterprise)\/bframe|hcaptcha\.com.*[#&?]frame=challenge/i;
const captchaPages =
  /^(?:just a moment|attention required|security check|are you (?:a )?(?:human|robot)|human verification|verify (?:that )?you are (?:a )?human|checking your browser)|\b(?:verify(?:ing)? (?:that )?you are (?:a )?(?:human|not a robot)|i'?m not a robot|press (?:and|&) hold to confirm|complete the (?:captcha|security check)|unusual traffic from your)/i;
const signInWords =
  /\b(?:log ?in|sign ?in|log ?on|anmelden|einloggen|connexion|se connecter|iniciar sesi[oó]n|accedi|entrar)\b/i;
const signInPaths =
  /(?:^|[/_-])(?:log-?in|sign-?in|logon|auth|sso|session\/new|accounts?\/login)(?:[/_.-]|$)/i;
const challengePaths =
  /(?:^|[/_-])(?:two-?factor|2fa|mfa|challenge|verify|verification|second-?factor)(?:[/_.-]|$)/i;
const chooserWords =
  /\b(?:choose how (?:you want )?to sign in|other ways to sign in|verify (?:it['’]s you|your identity)|two[- ]factor authentication|2[- ]step verification|select a verification method|choose a way to verify)\b/i;
const federatedSignInWords =
  /\b(?:(?:continue|sign[- ]?in|log[- ]?in) with (?:google|apple|github|microsoft|sso)|choose an account(?:\s+to continue)?|use another account)\b/i;
const googleGsiFrames = /accounts\.google\.com\/gsi\/(?:button|iframe|select)/i;
const googleAccountChooserWords = /\bchoose an account\b|\buse another account\b/i;
const approvals =
  /\b(?:(?:approve|confirm|allow) (?:the|this|your)? ?(?:sign[- ]?in|login|request)?.{0,40}\b(?:phone|device|app)|check your (?:phone|device)|we sent a notification to your|open the .{1,30} app .{0,40}(?:yes|approve|confirm)|tap (?:yes|approve))\b/i;
const passkeys =
  /\b(?:use (?:a|your) passkey|sign in with (?:a|your) passkey|continue with (?:a|your) passkey|passkey to sign in|waiting for (?:your )?(?:passkey|security key)|passkey verification|insert your security key|touch your security key|security key or passkey|verify (?:it's you )?with (?:a|your) passkey|use your (?:fingerprint|face) or)\b/i;
const consents =
  /\b(?:cookies?|consent|gdpr|before you continue|we value your privacy|your privacy choices|einwilligung|consentement)\b/i;

const words = ({ title, headings, text }: FrameFacts) => `${title} | ${headings} | ${text}`;

export interface Seen {
  readonly frames: readonly FrameFacts[];
  readonly fields: readonly FieldFacts[];
  readonly host: string;
}

export const codeFieldsOf = (fields: readonly FieldFacts[]): FieldFacts[] =>
  fields.filter((field) => field.how === 'text' && !field.is_closed && isCodeField(field));

/** One box for each character: so many of them are a code. */
const boxesOf = (fields: readonly FieldFacts[]): FieldFacts[] => {
  const single = fields.filter(({ characters_most, how }) => how === 'text' && characters_most === 1);
  return single.length >= 4 && single.length <= 8 ? single : [];
};

/** The fields in which a code, or a password in clear, stands now. */
export const holdsCode = (fields: readonly FieldFacts[]): FieldFacts[] => {
  const boxes = boxesOf(fields);
  return fields.filter(
    (field) =>
      field.how === 'text' &&
      !field.is_empty &&
      field.type !== 'password' &&
      (isCodeField(field) || boxes.includes(field) || /password/.test(field.autocomplete ?? '')),
  );
};

/**
 * A check that a person is there, on a page that can be read: a box in a form, or beside it. `asks`: it stands
 * there and has no answer yet. `open`: its puzzle lies over the page. `passed`: it has its answer, which holds for
 * a few minutes.
 */
export type Check = 'none' | 'asks' | 'open' | 'passed';
export function checkOf(frames: readonly FrameFacts[]): Check {
  const shown = frames.flatMap((frame) => frame.frames);
  const isBox = (address: string) => captchaFrames.test(address) && !/[?&#]size=invisible/.test(address);
  const answers = frames.flatMap((frame) => frame.answers);
  if (answers.length > 0 && answers.every(({ is_filled }) => is_filled)) return 'passed';
  if (shown.some((address) => puzzleFrames.test(address))) return 'open';
  return answers.length > 0 || shown.some(isBox) ? 'asks' : 'none';
}

export function wallOf({ frames, fields, host }: Seen): Wall | null {
  const main = frames[0];
  if (main === undefined) return null;
  const isShort = main.text_length < 1_500;
  const all = words(main);
  // A page that is there for the check alone has nothing else to fill in, and little to read. A box in the form of
  // a page is the form's, and is met when the form is sent (24 section 10).
  const check = checkOf(frames);
  const hasForm = fields.some(
    ({ how, type, is_closed }) => !is_closed && how !== 'tick' && type !== 'search',
  );
  const isForCheck = check === 'asks' && isShort && !hasForm;
  const saysSo = captchaPages.test(main.title) || (!hasForm && captchaPages.test(main.text));
  if (check === 'open' || isForCheck || (check !== 'passed' && isShort && saysSo)) return 'captcha';
  const passwords = fields.filter(({ type, is_closed }) => type === 'password' && !is_closed);
  const hasCode = codeFieldsOf(fields).length > 0 || boxesOf(fields).length > 0;
  if (hasCode && passwords.length === 0 && main.text_length < 4_000) return 'code';
  const isSignIn = signInPaths.test(main.path) || signInWords.test(`${main.title} | ${main.headings}`);
  // A forum with a small sign-in in its corner is still a page to read.
  if (passwords.length > 0 && (isSignIn || isShort)) return 'sign_in';
  const hasGoogleGsi = frames.some((frame) => frame.frames.some((src) => googleGsiFrames.test(src)));
  if (isShort && passwords.length === 0) {
    if (passkeys.test(all)) return 'passkey';
    if (approvals.test(all)) return 'device_approval';
    const hasName = fields.some(({ type }) => type === 'text' || type === 'email' || type === 'tel');
    if (isSignIn && hasName) return 'sign_in';
    if ((isSignIn || challengePaths.test(main.path)) && chooserWords.test(all)) return 'sign_in';
    if (isSignIn && (federatedSignInWords.test(all) || hasGoogleGsi)) return 'sign_in';
    if (host === 'accounts.google.com' && googleAccountChooserWords.test(all)) return 'sign_in';
  }
  if (main.over !== null && !consents.test(main.over.text) && main.over.text.length < 1_500) {
    if (
      signInWords.test(main.over.text) &&
      (passwords.length > 0 || federatedSignInWords.test(main.over.text) || hasGoogleGsi)
    ) {
      return 'sign_in';
    }
  }
  const isConsent =
    /^consent\./.test(host) ||
    (main.over !== null && main.over.behind < 800 && consents.test(main.over.text));
  return isConsent ? 'consent' : null;
}

/** Where a code that the page asks for would be. What cannot be told apart is `unknown`, and a person's. */
export function asksFor(frames: readonly FrameFacts[]): AsksFor {
  const text = frames.map(words).join(' ');
  if (
    /\b(?:authenticat(?:or|ion) app|authenticator|google authenticator|microsoft authenticator|1password|bitwarden|authy|totp|time[- ]based|code from (?:your |an )?(?:authentication )?app|code generated by your)\b/i.test(
      text,
    )
  ) {
    return 'authenticator_code';
  }
  if (
    /\b(?:sms|text message|text(?:ed)? (?:you|a code)|phone number ending|number that ends in|sent to your phone|whatsapp)\b/i.test(
      text,
    )
  ) {
    return 'sms_code';
  }
  if (/\b(?:e-?mail(?:ed)?|inbox|posteingang)\b/i.test(text)) return 'mail_code';
  if (
    /\b(?:two[- ]factor (?:authentication )?(?:code|token)|2fa (?:code|token)|2[- ]step verification code|one[- ]time password app)\b/i.test(
      text,
    )
  ) {
    return 'authenticator_code';
  }
  return 'unknown';
}

export const reasonOfWall = (wall: Exclude<Wall, 'consent' | 'code'>): HandOffReason => wall;

/** What a person is told. Of the page only its host, never its words. */
export function detailOfWall(wall: Wall, host: string): string {
  const what: Record<Wall, string> = {
    consent: `${host} asks for a choice about cookies or privacy before it shows the page.`,
    sign_in: `${host} asks for a sign-in.`,
    captcha: `${host} asks for a check that a person is there.`,
    code: `${host} asks for a sign-in code.`,
    device_approval: `${host} asks for an approval on a phone or another device.`,
    passkey: `${host} asks for a passkey or a security key.`,
  };
  return what[wall];
}
