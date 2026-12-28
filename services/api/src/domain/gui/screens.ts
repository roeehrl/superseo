/** Whether an agent can show a screen: "the body is valid against the screen list". Chapter 18b section 4.6. */
import {
  type AdminRole,
  adminRoleReaches,
  type MainRole,
  mainRoleReaches,
} from '@superseo/api-contract/manifest/access';
import { type RefusedError, refuse, type Server, screenOf } from '@superseo/api-contract/ops';
import { dateSchema, idSchema } from '@superseo/api-contract/primitives';
import {
  adminScreenManifest,
  mainScreenManifest,
  type ScreenManifest,
  type ScreenManifestEntry,
  type ScreenManifestParam,
} from '@superseo/api-contract/screens';

export const screenManifest = {
  main: mainScreenManifest satisfies ScreenManifest,
  admin: adminScreenManifest satisfies ScreenManifest,
} as const;

/** What the server answers in the place of the page, which is then not asked. */
export interface NotShown {
  readonly answer: 'not_found' | 'forbidden';
  readonly why: string;
}

function opensFor(server: Server, role: string, screen: ScreenManifestEntry): boolean {
  if (screen.role === 'anyone' || screen.role === 'signed_in') return true;
  return server === 'main'
    ? mainRoleReaches(role as MainRole, screen.role as MainRole)
    : adminRoleReaches(role as AdminRole, screen.role as AdminRole);
}

const isDate = (text: string): boolean => dateSchema.safeParse(text).success;
/** `2027-01-01` and `2027-01-12`, with anything that is no digit between them. */
const twoDates = /^(\d{4}-\d{2}-\d{2})\D+(\d{4}-\d{2}-\d{2})$/;
function isTwoDates(text: string): boolean {
  const [, from = '', to = ''] = twoDates.exec(text) ?? [];
  return isDate(from) && isDate(to) && from <= to;
}

const isNumber = (text: string): boolean => /^-?\d+(\.\d+)?$/.test(text);
/** A step of a run or of a session has no id of its own in an address: `run.step_get` names it by its number. */
const isId = (name: string, text: string): boolean =>
  idSchema.safeParse(text).success || (name === 'step' && /^\d+$/.test(text));

/** What is wrong with the value of a parameter, in words. A `key` and a `text` say no more, and take any. */
function wrongValue(param: ScreenManifestParam, value: string): string | undefined {
  if (value === '') return `${param.name} is empty. Leave it out.`;
  const { values } = param;
  if (param.type === 'date') return isDate(value) ? undefined : `${param.name} is a day, such as 2027-01-12.`;
  if (param.type === 'number') return isNumber(value) ? undefined : `${param.name} is a number.`;
  if (param.type === 'boolean') {
    return value === 'true' || value === 'false' ? undefined : `${param.name} is true or false.`;
  }
  if (param.type === 'id')
    return isId(param.name, value) ? undefined : `${param.name} is the id of a record.`;
  if (values === undefined || values.includes(value)) return undefined;
  if (param.two_dates === true && isTwoDates(value)) return undefined;
  return `${param.name} is one of ${values.join(', ')}${param.two_dates === true ? ', or two dates' : ''}.`;
}

/** What is wrong with the parameters: one that the screen does not have, lacks or cannot read. */
function wrongParams(
  screen: ScreenManifestEntry,
  params: Readonly<Record<string, string>>,
): RefusedError | undefined {
  const wrong = (text: string) => refuse.invalid('params', text);
  const names = screen.params.map((param) => param.name);
  for (const name of Object.keys(params)) {
    if (!names.includes(name)) {
      return wrong(`${screen.name} has no parameter ${name}. It has: ${names.join(', ') || 'none'}.`);
    }
  }
  for (const param of screen.params) {
    const value = params[param.name];
    if (value === undefined) {
      if (param.required === true) return wrong(`${screen.name} needs the parameter ${param.name}.`);
      continue;
    }
    const text = wrongValue(param, value);
    if (text !== undefined) return wrong(text);
  }
  return undefined;
}

/**
 * Null: the page may be asked. A login's level closes no screen that the person's role opens, because every READ
 * is open at the lowest level (20 section 1). What no agent may show at all says `can_be_shown`.
 */
export function whyNotShown(
  server: Server,
  role: string | null,
  name: string,
  params: Readonly<Record<string, string>>,
): NotShown | null {
  const screen = screenOf(server, name);
  if (screen === undefined) {
    const { pages_outside: pages, states }: ScreenManifest = screenManifest[server];
    if (pages.includes(name) || states.includes(name)) {
      return { answer: 'forbidden', why: `No agent shows ${name}: it is no screen of the list.` };
    }
    return { answer: 'not_found', why: `There is no screen ${name}. gui.manifest lists them.` };
  }
  const wrong = wrongParams(screen, params);
  if (wrong !== undefined) throw wrong;
  if (!screen.can_be_shown || name === 'BrowserSession') {
    return {
      answer: 'forbidden',
      why:
        name === 'BrowserSession'
          ? 'No agent shows BrowserSession: the live browser view never registers a view.'
          : `No agent shows ${name}: the phone app takes no part.`,
    };
  }
  if (role === null || !opensFor(server, role, screen)) {
    return {
      answer: 'forbidden',
      why: `${name} opens for the role ${screen.role}, and the person has less.`,
    };
  }
  return null;
}

/**
 * What a page says of itself is a screen of the list with its own parameters and values, as an intent for it would
 * have to be, and nothing else is kept or told to an agent. A page that is no such screen, such as a sign-in page
 * or the phone app, never registers a view (01 section 11). Undefined: it is one.
 */
export function wrongReport(
  server: Server,
  { screen: name, params }: { readonly screen: string; readonly params: Readonly<Record<string, string>> },
): RefusedError | undefined {
  const screen = screenOf(server, name);
  if (screen === undefined || !screen.can_be_shown || name === 'BrowserSession') {
    return refuse.invalid(
      'screen',
      `${name} is no screen that registers a view. A reload gets the new list.`,
    );
  }
  return wrongParams(screen, params);
}

export function checkReported(server: Server, state: Parameters<typeof wrongReport>[1]): void {
  const wrong = wrongReport(server, state);
  if (wrong !== undefined) throw wrong;
}
