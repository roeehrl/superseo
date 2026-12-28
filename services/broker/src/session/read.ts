/**
 * One step of a read (23 section 14): the address, the element or the field is checked here again, on the page as
 * it stands, whatever the platform has checked before. A read presses nothing that sends anything, but in the
 * search fields that the rule of the place names.
 */
import { type ArgsOf, type BrokerAsks, FaultError, isClosedAddress } from '@superseo/browser-protocol';
import { type Answer, mayRead } from '@superseo/guardrails/browser';
import { OutOfReachError } from '../page/hands.ts';
import {
  chooseOption,
  controlsOfPage,
  focusOn,
  opensMore,
  scrollPage,
  selectAllOf,
  submitterOf,
  valueIn,
} from '../page/in-page.ts';
import { BlockedError, type FieldOnPage, NotOpenedError } from '../page/page.ts';
import type { NodeRef } from '../page/world.ts';
import type { Desk } from './desk.ts';
import { findFields, isSame } from './fields.ts';

type Read = ArgsOf<BrokerAsks, 'read'>;
export type Step = Read['step'];
/** What the line of the step says of the element. */
export interface Stepped {
  readonly element: string | null;
}

const lineOf = {
  look: 'look',
  open: 'open',
  follow_link: 'open',
  scroll: 'scroll',
  expand: 'expand',
  change_tab: 'change_tab',
  type: 'type',
  press: 'press',
} as const;
export const lineOfStep = (step: Step) => lineOf[step.kind];

const must = (answer: Answer): void => {
  if (!answer.ok) throw new BlockedError(answer.reason);
};

export async function takeStep(desk: Desk, { step, rules }: Read): Promise<Stepped> {
  const { page, tabs, hands } = desk;
  const { world, names } = page;
  const settle = () => tabs.settle(15_000, desk.signal());

  const elementOf = (name: string): NodeRef => {
    const ref = names.find(name);
    if (ref === null)
      throw new OutOfReachError(`There is no element ${name} on this page. Look at it again.`);
    return ref;
  };
  async function fieldOf(name: string): Promise<FieldOnPage> {
    const found = findFields(await page.fields(), name).filter(({ facts }) => !facts.is_closed);
    const [field] = found;
    if (field === undefined) throw new OutOfReachError('There is no such field on this page');
    if (found.length > 1) throw new OutOfReachError('This page has more than one field of this name');
    return field;
  }

  /** A list of the place's own: addresses that change something when they are only opened. */
  const mustBeOpen = (address: string): void => {
    if (!isClosedAddress(address, rules.closed_addresses)) return;
    throw new BlockedError('The rule of this place names this address as one that a read does not open');
  };

  switch (step.kind) {
    case 'look':
      return { element: null };
    case 'open':
      must(mayRead(step, rules, rules));
      mustBeOpen(step.address);
      await page.open(step.address);
      return { element: null };
    case 'follow_link': {
      must(mayRead(step, rules, rules));
      mustBeOpen(step.address);
      const ref = elementOf(step.element);
      const link = await world.withNodes([ref], (kit, element) => {
        const one = element.closest('a');
        return one === null ? null : { href: one.href, text: kit.textOf(one) };
      });
      if (link === null) throw new OutOfReachError('This element is no link');
      if (URL.parse(link.href)?.href !== URL.parse(step.address)?.href) {
        throw new BlockedError('This link goes to another address than the one that was named');
      }
      await page.open(step.address);
      return { element: link.text };
    }
    case 'scroll': {
      const [main] = await page.frames();
      if (main !== undefined)
        await world.run({ session: main.session, frame: main.frame }, scrollPage, step.to);
      await settle();
      return { element: null };
    }
    case 'expand': {
      const ref = elementOf(step.element);
      const does = await world.withNodes([ref], opensMore);
      const text = await world.withNodes([ref], (kit, one) => kit.textOf(one));
      if (does === 'sends') {
        throw new BlockedError('A read opens what is folded on a page, and presses nothing that may send');
      }
      if (does === 'opens') {
        await hands.click(ref);
        await settle();
      }
      return { element: text };
    }
    case 'change_tab':
      if (!tabs.change(step.tab)) throw new OutOfReachError(`There is no tab ${step.tab}`);
      await settle();
      return { element: null };
    case 'type': {
      const field = await fieldOf(step.field);
      must(mayRead({ kind: 'type', field: field.facts }, rules, rules));
      const { how } = field.facts;
      if (how === 'select') {
        if (!(await world.withNodes([field.ref], chooseOption, step.text))) {
          throw new OutOfReachError('The list of this field has no such entry');
        }
      } else if (how === 'text' || how === 'rich') {
        await hands.click(field.ref);
        await world.withNodes([field.ref], selectAllOf);
        await hands.press('Backspace');
        await hands.paste(step.text);
        if ((await world.withNodes([field.ref], valueIn)) !== step.text) {
          throw new OutOfReachError('The field did not take the text');
        }
      } else throw new OutOfReachError('Nothing can be typed into this field');
      await settle();
      return { element: field.facts.label ?? field.facts.name };
    }
    case 'press': {
      const field = await fieldOf(step.field);
      must(mayRead({ kind: 'press', field: field.facts }, rules, rules));
      const before = await page.mark();
      if (field.facts.how === 'text') {
        await world.withNodes([field.ref], focusOn);
        await hands.press('Enter');
        await settle();
      }
      if ((await page.mark()) === before) {
        const [button] = await world.findNear(field.ref, submitterOf);
        if (button !== undefined) {
          await hands.click(button.ref);
          await settle();
        }
      }
      return { element: field.facts.label ?? field.facts.name };
    }
  }
}

/**
 * Answers a question about cookies or privacy with the one control that the rule of the place names, and presses
 * nothing else there. False: the rule names none that stands on the page, or its name stands there twice.
 */
export async function passConsent(desk: Desk, names: readonly string[]): Promise<boolean> {
  const { page, hands, tabs } = desk;
  if (names.length === 0) return false;
  const all: { ref: NodeRef; label: string }[] = [];
  for (const { url, ...frame } of await page.frames()) {
    if (/^https?:/.test(url) && !page.may(url, 'frame').ok) continue;
    for (const { ref, facts } of await page.world.find(frame, controlsOfPage)) {
      if (!facts.is_closed) all.push({ ref, label: facts.label });
    }
  }
  const fitting = names.map((name) => all.filter(({ label }) => isSame(label, name)));
  const [control, ...more] = fitting.find((found) => found.length > 0) ?? [];
  if (control === undefined || more.length > 0) return false;
  await hands.click(control.ref);
  await tabs.settle(15_000, desk.signal());
  desk.line({ what: 'press', by: 'broker', address: page.url, element: control.label });
  return true;
}

/** What went wrong, as the platform and the log are told. Text of the page is in none of it. */
export function faultOf(error: unknown): FaultError {
  if (error instanceof FaultError) return error;
  if (error instanceof BlockedError) return new FaultError('blocked', error.message);
  if (error instanceof NotOpenedError || error instanceof OutOfReachError) {
    return new FaultError('failed', error.message);
  }
  if (error instanceof Error && error.name === 'NoPageAnswerError') {
    return new FaultError('page_dead', 'The page did not answer');
  }
  if (error instanceof Error && error.name === 'BrowserGoneError') {
    return new FaultError('no_session', 'The browser of this session is gone');
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return new FaultError(
      'state',
      'The step was interrupted: somebody took the keyboard, or the session ends',
    );
  }
  return new FaultError('failed', 'The page changed while the step was done. Look at it again.');
}
