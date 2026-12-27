/**
 * A write that was released (23 section 14, 24 section 10): these fields, with these values to the character, on
 * this page, and one control. Every step is compared with what was released, on the page as it stands, and what
 * does not fit is a person's to decide. The line in the action log is there before the control is pressed, so a
 * write whose end nobody saw is known, and is never done twice.
 */
import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import type { AnswerOf, ArgsOf, BrokerAsks } from '@superseo/browser-protocol';
import { type ApprovedWrite, mayWrite } from '@superseo/guardrails/browser';
import type { Cdp } from '../chrome/cdp.ts';
import { inJail, uploadsFolder } from '../chrome/launch.ts';
import {
  chooseOption,
  complaintOf,
  controlsOfPage,
  selectAllOf,
  setMoment,
  valueIn,
  wrongInForm,
} from '../page/in-page.ts';
import { BlockedError, type FieldOnPage, NotOpenedError } from '../page/page.ts';
import type { NodeRef } from '../page/world.ts';
import type { Desk, HandOff } from './desk.ts';
import { findFields, isSame } from './fields.ts';
import { passWalls } from './sign-in.ts';

export type Act = ArgsOf<BrokerAsks, 'act'>;
export type Acted = AnswerOf<BrokerAsks, 'act'>;

class NotAsReleasedError extends Error {}
const yesWords = /^(?:true|yes|on|1|x|checked|ja|oui|s[ií])$/i;
const noWords = /^(?:false|no|off|0|unchecked|nein|non|)$/i;

export async function carryOut(
  desk: Desk,
  options: {
    readonly act: Act;
    readonly cdp: Cdp;
    /** The session's own home, outside the jail. */
    readonly home: string;
    readonly fetch: typeof fetch;
    /** An earlier write left something in the fields of the page in front. */
    readonly is_touched: boolean;
    /** From now on something of this write stands in the page. */
    readonly onTouch: () => void;
    /** From here on nobody may do it again. */
    readonly onPress: () => void;
  },
): Promise<Acted> {
  const { act, cdp, home, onPress, onTouch } = options;
  const { page, tabs, hands } = desk;
  const { world } = page;
  const settle = () => tabs.settle(15_000, desk.signal());
  const toPerson = ({ reason, detail, origin }: HandOff): Acted => ({
    outcome: 'hand_off',
    reason,
    detail,
    origin,
  });
  const outside = (detail: string): Acted =>
    toPerson({ reason: 'outside_payload', detail, origin: page.origin });

  const approved: ApprovedWrite = {
    address: act.address,
    fields: [...act.fields, ...act.files.map(({ field, name }) => ({ name: field, value: name }))],
    control: act.control ?? '',
  };
  const typed: string[] = [];
  let pressed = false;
  const check = (step: Parameters<typeof mayWrite>[0]) => {
    desk.gate();
    const may = mayWrite(step, approved, { rule: act.rules, typed, person_attached: false, pressed });
    if (!may.ok) throw new NotAsReleasedError(may.reason);
  };
  const wrong = (what: string) => new NotAsReleasedError(what);

  async function fill(name: string, value: string): Promise<FieldOnPage> {
    const found = findFields(await page.fields(), name);
    const isChoice = found.length > 0 && found.every(({ facts }) => facts.how === 'choice');
    const fitting = isChoice ? found.filter(({ facts }) => isSame(facts.option, value)) : found;
    const [field] = fitting;
    if (field === undefined)
      throw wrong(`The page has no field "${name}"${isChoice ? ' with this choice' : ''}`);
    if (fitting.length > 1) throw wrong(`The page has more than one field "${name}"`);
    const { ref, facts } = field;
    if (facts.is_closed) throw wrong(`The field "${name}" cannot be filled in`);
    if (facts.type === 'password') throw wrong(`The field "${name}" is one for a password`);
    check({ kind: 'type', page: page.url, field: facts, value });
    onTouch();
    const stands = () => world.withNodes([ref], valueIn);
    switch (facts.how) {
      case 'text':
      case 'rich': {
        if (facts.characters_most !== null && value.length > facts.characters_most) {
          throw wrong(`The field "${name}" takes ${facts.characters_most} characters at most`);
        }
        await hands.click(ref);
        await world.withNodes([ref], selectAllOf);
        await hands.press('Backspace');
        if (value !== '') await hands.paste(value);
        const lines = (text: string) => text.replace(/\r\n?/g, '\n').replace(/\n{2,}/g, '\n');
        const now = await stands();
        // A rich field shows paragraphs where a line ends. A plain one holds exactly what was typed.
        const isIn =
          facts.how === 'rich' ? lines(now) === lines(value) : now === value.replace(/\r\n?/g, '\n');
        if (!isIn) throw wrong(`The field "${name}" does not hold the released text to the character`);
        break;
      }
      case 'select':
        if (!(await world.withNodes([ref], chooseOption, value))) {
          throw wrong(`The list "${name}" has no such entry`);
        }
        break;
      case 'choice':
      case 'tick': {
        if (facts.how === 'tick' && !yesWords.test(value) && !noWords.test(value)) {
          throw wrong(`"${name}" is a tick, and is given as true or false`);
        }
        const wanted = facts.how === 'choice' || yesWords.test(value) ? 'true' : 'false';
        if ((await stands()) !== wanted) {
          await hands.click(await labelOrSelf(ref));
        }
        if ((await stands()) !== wanted) throw wrong(`"${name}" could not be chosen`);
        break;
      }
      case 'moment':
        if (!(await world.withNodes([ref], setMoment, value))) {
          throw wrong(`The field "${name}" does not take this value`);
        }
        break;
      case 'file':
        throw wrong(`The field "${name}" takes a file`);
    }
    typed.push(name);
    desk.line({ what: 'type', address: page.url, element: facts.label ?? facts.name });
    return field;
  }

  /** What a person would click: the drawn box, or the label where the box itself is hidden. */
  async function labelOrSelf(ref: NodeRef): Promise<NodeRef> {
    const [seen] = await world.findNear(ref, (kit, element) => {
      const { labels } = element as HTMLInputElement;
      const label = kit.isShown(element) ? undefined : [...(labels ?? [])].find(kit.isShown);
      return { nodes: [label ?? element], facts: [null] };
    });
    return seen?.ref ?? ref;
  }

  async function attach(file: Act['files'][number], index: number): Promise<FieldOnPage> {
    const files = (await page.fields()).filter(({ facts }) => facts.how === 'file');
    const named = findFields(files, file.field);
    const [field] = named;
    if (field === undefined || named.length > 1)
      throw wrong(`The page has no single file field "${file.field}"`);
    check({ kind: 'type', page: page.url, field: { ...field.facts, name: file.field }, value: file.name });
    // Only the last part of the name, and nothing that a file system reads.
    const name = `${index}-${file.name.replace(/[^\p{L}\p{N}._ -]/gu, '_').replace(/^\.+/, '_')}`;
    const path = join(home, uploadsFolder, name);
    // The link itself is in no error: whoever has it has the file.
    const answer = await options.fetch(file.link, { signal: desk.signal() }).catch(() => null);
    if (!answer?.ok || answer.body === null) throw wrong(`The file "${file.name}" could not be fetched`);
    let size = 0;
    // It stops at the first byte too many: the place it goes to is memory.
    async function* noMore(pieces: AsyncIterable<Uint8Array>) {
      for await (const piece of pieces) {
        size += piece.length;
        if (size > file.size_bytes) return;
        yield piece;
      }
    }
    const body = Readable.fromWeb(answer.body as ReadableStream);
    await pipeline(body, noMore, createWriteStream(path, { mode: 0o600 })).catch(async (error: unknown) => {
      await rm(path, { force: true });
      desk.gate();
      if (size <= file.size_bytes) throw error;
    });
    if (size !== file.size_bytes) {
      await rm(path, { force: true });
      throw wrong(`The file "${file.name}" is not the released one`);
    }
    await cdp.send(
      'DOM.setFileInputFiles',
      { files: [inJail(uploadsFolder, name)], backendNodeId: field.ref.node },
      field.ref.session,
    );
    typed.push(file.field);
    desk.line({ what: 'type', address: page.url, element: field.facts.label ?? field.facts.name });
    return field;
  }

  async function controlOf(label: string): Promise<{ ref: NodeRef; label: string }> {
    const found: { ref: NodeRef; label: string }[] = [];
    let closed = false;
    for (const { url, ...frame } of await page.frames()) {
      if (/^https?:/.test(url) && !page.may(url, 'frame').ok) continue;
      for (const { ref, facts } of await world.find(frame, controlsOfPage)) {
        if (!isSame(facts.label, label)) continue;
        if (facts.is_closed) closed = true;
        else found.push({ ref, label: facts.label });
      }
    }
    const [control] = found;
    if (control === undefined) {
      throw wrong(closed ? `"${label}" cannot be pressed yet` : `The page has no control "${label}"`);
    }
    if (found.length > 1) throw wrong(`The page has more than one control "${label}"`);
    return control;
  }

  try {
    if (page.url !== act.address || options.is_touched) {
      await page.open(act.address);
      desk.line({ what: 'open', address: page.url });
    }
    const isSigned = desk.open.profile !== null;
    const stop = await passWalls(desk);
    if (stop !== null) return toPerson(stop);
    // A sign-in often leads to the front page.
    if (isSigned && page.url !== act.address) await page.open(act.address);

    const fields: FieldOnPage[] = [];
    for (const { name, value } of act.fields) fields.push(await fill(name, value));
    for (const [index, file] of act.files.entries()) fields.push(await attach(file, index));
    await settle();
    // A page may change one field when another is filled in.
    for (const [index, { name, value }] of act.fields.entries()) {
      const field = fields[index];
      if (field === undefined || field.facts.how !== 'text') continue;
      if ((await world.withNodes([field.ref], valueIn)) !== value.replace(/\r\n?/g, '\n')) {
        throw wrong(`The page changed what stands in "${name}"`);
      }
    }
    if (act.control === null) {
      const last = desk.line({ what: 'look', address: page.url, once: act.once });
      await last.sent;
      onPress();
      return { outcome: 'done', url: page.url, step: last.n };
    }

    const control = await controlOf(act.control);
    check({ kind: 'press', page: page.url, control: control.label });
    for (const session of new Set(fields.map(({ ref }) => ref.frame))) {
      const [one, ...more] = fields.filter(({ ref }) => ref.frame === session).map(({ ref }) => ref);
      if (one === undefined) continue;
      const amiss = await world.withNodes([one, ...more] as [NodeRef], wrongInForm as never);
      if (amiss !== null)
        return outside('The page wants another field, or another value, before it is sent.');
    }
    const line = {
      what: 'press',
      address: page.url,
      element: control.label,
      once: act.once,
    } as const;
    const unknown = {
      ...line,
      outcome: 'failed',
      reason: 'It was pressed, and its end is not known',
    } as const;
    const { n, sent } = desk.line(unknown);
    await sent;
    desk.gate();
    const before = await page.mark();
    const from = page.url;
    tabs.front.blocked = null;
    pressed = true;
    onPress();
    await hands.click(control.ref);
    await settle();

    if (tabs.front.blocked !== null) {
      const reason = 'The page wanted to go on to a site that is not on the list';
      desk.line({ ...line, outcome: 'blocked', reason }, { n });
      await page.leaveError();
      return outside(`${reason}. Look whether it was sent.`);
    }
    const wall = await page.wall();
    if (wall !== null && wall !== 'consent') {
      desk.line({ ...unknown, reason: 'The page asked for something else after it was pressed' }, { n });
      const stop_ = await passWallsLater(wall);
      return toPerson(stop_);
    }
    const [main] = await page.frames();
    const complaint =
      main === undefined
        ? null
        : await world.run({ session: main.session, frame: main.frame }, complaintOf).catch(() => null);
    const isUnchanged = (await page.mark()) === before;
    if (isUnchanged || (complaint !== null && page.url === from)) {
      const reason = isUnchanged ? 'Nothing changed on the page' : 'The page did not take it';
      desk.line({ ...line, outcome: 'failed', reason }, { n });
      return outside(`${reason} after "${act.control}" was pressed. Look whether it was sent.`);
    }
    await desk.line({ ...line, address: page.url }, { n, is_progress: true }).sent;
    return { outcome: 'done', url: page.url, step: n };
  } catch (error) {
    if (error instanceof NotAsReleasedError) {
      if (!pressed)
        desk.line({ what: 'press', address: page.url, outcome: 'blocked', reason: error.message });
      return outside(`${error.message}.`);
    }
    if (error instanceof BlockedError || error instanceof NotOpenedError) {
      desk.line({
        what: 'open',
        address: act.address,
        outcome: error instanceof BlockedError ? 'blocked' : 'failed',
        reason: error.message,
      });
    }
    throw error;
  }

  /** After the press nothing is typed any more: the wall is a person's, also one that a rule could pass. */
  async function passWallsLater(wall: Exclude<Awaited<ReturnType<typeof page.wall>>, null | 'consent'>) {
    const reason = wall === 'code' ? 'code_without_source' : wall;
    const detail = `${page.host} asked for something else after "${act.control}" was pressed. Look whether it was sent.`;
    return { reason, detail, origin: page.origin } as const;
  }
}
