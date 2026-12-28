/**
 * Showing the work in the person's own page, on both servers. Chapter 01 section 11, chapter 18b section 4.6.
 * What a show tool answers is never an error of the work: "Not shown" comes with the reason and the link.
 */
import { type Server, type ShownScreen, screenOf } from '@superseo/api-contract/ops';
import type { Answer, Refusal } from '@superseo/api-contract/primitives';
import {
  adminScreenManifest,
  mainScreenManifest,
  type ScreenManifestEntry,
} from '@superseo/api-contract/screens';
import { z } from 'zod';
import { ok, refusedWith, type ToolResult } from '../answers.ts';
import { nearest } from '../catalog.ts';
import { dataOf, extrasOf, gaps, gather, refusedWhole, whole } from '../compose.ts';
import type { McpHost } from '../host.ts';
import { at, textAt } from '../read.ts';
import { linkTo, showFor } from '../show.ts';
import { defineTool, given, keyField, sizeFields, type Tool, type ToolRun } from '../tool.ts';

/** What the page answers to an intent, and what the agent does next. Chapter 18b section 4.6. */
export const pageAnswers = {
  ok: 'Shown.',
  held: 'the person is busy in the page: typing, in a dialog, with unsaved edits or in a browser session',
  stopped: 'the person stopped the showing in this tab. Do not try again',
  not_found: 'the page did not find it',
  forbidden: 'this login or the person may not open that screen',
  unsupported: 'the page is an older build that does not know it',
  no_view: 'no tab of the app is open that can show it',
  timeout: 'the page did not answer in time',
} as const;
export type PageAnswer = keyof typeof pageAnswers;

const isPageAnswer = (word: string | undefined): word is PageAnswer =>
  word !== undefined && Object.hasOwn(pageAnswers, word);

/** The limits of a mark. Chapter 18b section 4.6. */
const marksPerCall = 12;
const strokePoints = 300;
const markText = 200;

const fraction = z.number().min(0).max(1);
const pointSchema = z.strictObject({ x: fraction, y: fraction });
const anchorSchema = z
  .union([
    z.strictObject({ testid: z.string().min(1).max(200) }),
    z.strictObject({
      text: z.string().min(1).max(markText),
      kind: z.string().max(40).optional(),
      nth: z.int().min(1).optional(),
      exact: z.boolean().optional(),
    }),
    z.strictObject({ x: fraction, y: fraction, width: fraction.optional(), height: fraction.optional() }),
  ])
  .describe(
    'Where it is: by "testid", which the screen list gives for each screen, by the "text" that a person sees, or by fractions of the page from 0 to 1.',
  );
const colours = ['agent', 'blue', 'green', 'purple', 'grey'] as const;
const markFields = {
  text: z.string().max(markText).optional().describe('A short plain line beside the mark.'),
  colour: z.enum(colours).optional(),
  seconds: z
    .int()
    .min(1)
    .max(600)
    .optional()
    .describe('How long it stays. Left out: until the page moves on.'),
};
const markSchema = z.discriminatedUnion('shape', [
  z.strictObject({
    shape: z.enum(['pointer', 'outline', 'circle', 'highlight', 'underline']),
    anchor: anchorSchema,
    ...markFields,
  }),
  z.strictObject({
    shape: z.literal('note'),
    anchor: anchorSchema,
    ...markFields,
    text: z.string().min(1).max(markText),
  }),
  z.strictObject({
    shape: z.literal('step'),
    anchor: anchorSchema,
    number: z.int().min(1).max(99),
    ...markFields,
  }),
  z.strictObject({ shape: z.literal('arrow'), from: anchorSchema, to: anchorSchema, ...markFields }),
  z.strictObject({
    shape: z.literal('stroke'),
    points: z.array(pointSchema).min(2).max(strokePoints),
    ...markFields,
  }),
]);
const marksSchema = z.array(markSchema).min(1).max(marksPerCall);

const screenField = z
  .string()
  .min(1)
  .max(100)
  .describe('The name of a screen, such as "show.result.screen" of an answer. The gui tool lists them.');
const paramsField = z
  .record(z.string(), z.string())
  .default({})
  .describe('The parameters of the screen, such as "show.result.params" of an answer.');
const viewField = {
  view_id: z.uuid().optional().describe('One open tab. Left out: the one the person looked at last.'),
};

const screensOf = (server: Server): readonly ScreenManifestEntry[] =>
  server === 'admin' ? adminScreenManifest.screens : mainScreenManifest.screens;

type Intent = Readonly<Record<string, unknown>> & { readonly kind: 'show' | 'mark' | 'clear' | 'look' };

const send = (run: ToolRun, intent: Intent, step: string): Promise<Answer<unknown>> =>
  run.host.server === 'admin'
    ? run.admin('gui.intent_send', intent, { step })
    : run.main('gui.intent_send', intent, { step });

const link = (run: ToolRun, viewId: string | undefined): Promise<Answer<unknown>> =>
  run.host.server === 'admin'
    ? run.admin('gui.link_set', given({ view_id: viewId }), { step: 'link' })
    : run.main('gui.link_set', given({ view_id: viewId }), { step: 'link' });

/** Why nothing was shown, or that it was: the word of the page, or the reason of a refusal. */
interface Said {
  /** Only where the page said it, or where a refusal means the same. */
  readonly word?: PageAnswer;
  readonly reason?: Refusal['reason'] | 'failed';
  readonly why?: string;
}

const sameWord: Readonly<Partial<Record<Refusal['reason'], PageAnswer>>> = {
  not_found: 'not_found',
  level: 'forbidden',
  role: 'forbidden',
  never: 'forbidden',
  // The link has no tab to go to.
  state: 'no_view',
};

/** A refusal of a show tool stops nobody's work. It keeps its own reason: a limit is no closed page. */
function saidBy({ reason, next }: Refusal): Said {
  const word = sameWord[reason];
  return {
    reason,
    ...(word === undefined ? {} : { word }),
    ...(next === undefined ? {} : { why: next.text }),
  };
}

const failedInside: Said = { reason: 'failed', why: 'something failed inside SuperSEO, and it is logged' };

function saidOf(answer: Answer<unknown>): Said {
  if (answer.status === 'refused') return saidBy(answer.refusal);
  const data = dataOf(answer);
  const word = textAt(data, 'answer', 'result.answer', 'result', 'outcome', 'state');
  const why = textAt(data, 'why', 'result.why', 'reason', 'result.reason', 'text');
  return { word: isPageAnswer(word) ? word : 'timeout', ...(why === undefined ? {} : { why }) };
}

const whyOf = ({ word, why }: Said): string =>
  (why ?? (word === undefined ? 'it was refused' : pageAnswers[word])).replace(/\.$/, '');

type Target = ShownScreen;

/** The screen that a view showed last, where an answer about the view names it. */
function lastScreen(server: Server, ...answers: readonly Answer<unknown>[]): Target | undefined {
  for (const answer of answers) {
    const data = dataOf(answer);
    for (const held of [data, at(data, 'view'), at(data, 'view_state'), at(data, 'state')]) {
      const screen = textAt(held, 'screen');
      const entry = screen === undefined ? undefined : screenOf(server, screen);
      if (entry === undefined) continue;
      const given = z.record(z.string(), z.string()).safeParse(at(held, 'params'));
      return { screen: entry.name, params: given.success ? given.data : {} };
    }
  }
  return undefined;
}

function shownResult(
  { server, origin }: Pick<McpHost, 'server' | 'origin'>,
  said: Said,
  target?: Target,
  page?: unknown,
): ToolResult {
  // The person can always open the app itself, whatever is known of the screen.
  const address = (target && linkTo(server, origin, target)) ?? new URL('/', origin).href;
  const show = target === undefined ? undefined : showFor(server, origin, { result: target });
  const marks = at(page, 'marks') ?? at(page, 'result.marks');
  const shown = said.word === 'ok';
  return {
    answer: ok(
      {
        shown,
        ...(said.word === undefined ? {} : { answer: said.word }),
        ...(said.reason === undefined ? {} : { reason: said.reason }),
        text: shown ? pageAnswers.ok : `Not shown: ${whyOf(said)}. Carry on. Link: ${address}`,
        ...(marks === undefined ? {} : { marks }),
      },
      show === undefined ? {} : { show },
    ),
  };
}

const shownBy = (run: ToolRun, answer: Answer<unknown>, target?: Target): ToolResult =>
  shownResult(run.host, saidOf(answer), target, dataOf(answer));

/** What a show tool says when its call was refused or failed: never an error of the work. */
const notShown = (host: McpHost, refusal: Refusal | null, target?: Target): ToolResult =>
  shownResult(host, refusal === null ? failedInside : saidBy(refusal), target);

const noScreenText = (server: Server, name: string): string =>
  `There is no screen ${name.slice(0, 100)}. The closest names are ${nearest(
    name.slice(0, 100),
    screensOf(server).map((screen) => screen.name),
  ).join(', ')}.`;

const noSuchScreen = (server: Server, name: string): ToolResult => ({
  answer: refusedWith({
    reason: 'not_found',
    field: 'screen',
    next: { text: noScreenText(server, name) },
  }),
});

/** The screen that an input names, when it is one that can be linked to. */
function targetIn(server: Server, input: unknown): Target | undefined {
  const asked = z.object({ screen: screenField, params: paramsField }).safeParse(input);
  if (!asked.success) return undefined;
  const entry = screenOf(server, asked.data.screen);
  return entry === undefined || wrongParam(entry, asked.data.params) !== undefined ? undefined : asked.data;
}

/** The parameters that the path of a screen still needs, or that the screen does not have. */
function wrongParam(
  screen: ScreenManifestEntry,
  params: Readonly<Record<string, string>>,
): string | undefined {
  const names = screen.params.map((param) => param.name);
  const unknown = Object.keys(params).find((name) => !names.includes(name));
  if (unknown !== undefined)
    return `${screen.name} has no parameter ${unknown}. It has: ${names.join(', ') || 'none'}.`;
  const missing = screen.params.find((param) => param.required === true && params[param.name] === undefined);
  return missing === undefined ? undefined : `${screen.name} needs the parameter ${missing.name}.`;
}

export function pageTools(server: Server): readonly Tool[] {
  const admin = server === 'admin';
  const reading = admin
    ? 'the screen, its parameters and the names of its controls, never its content'
    : 'the screen, its parameters and what is on it';
  return [
    defineTool({
      name: 'gui',
      title: 'Screens and open pages',
      effect: 'read',
      outward: false,
      operations: ['gui.manifest', 'gui.view_list', 'gui.prefs_get'],
      description:
        'Lists the screens of the app with their parameters and the places a mark can point at, the pages that the person has open, and how much of your work they want to see. "words" keeps the list short.',
      input: z.strictObject({
        words: z
          .string()
          .max(100)
          .optional()
          .describe('Only screens whose name or sentence has one of these words.'),
        screen: z.string().max(100).optional().describe('Only this screen, with everything about it.'),
        ...sizeFields,
      }),
      async run(run, { words, screen }) {
        const found = await gather(run, {
          screens: () => (admin ? run.admin('gui.manifest', {}, whole) : run.main('gui.manifest', {}, whole)),
          views: () => (admin ? run.admin('gui.view_list', {}) : run.main('gui.view_list', {})),
          prefs: () => (admin ? run.admin('gui.prefs_get', {}) : run.main('gui.prefs_get', {})),
        });
        const refused = refusedWhole(found);
        if (refused !== undefined) return { answer: refused };
        if (screen !== undefined && screenOf(server, screen) === undefined)
          return noSuchScreen(server, screen);
        const asked = (words ?? '').toLowerCase().split(/\s+/).filter(Boolean);
        // The operation serves this same list. It is long, so the tool keeps the lines that were asked for.
        const screens = screensOf(server)
          .filter((entry) => screen === undefined || entry.name === screen)
          .filter((entry) => {
            const text = `${entry.name} ${entry.sentence}`.toLowerCase();
            return asked.length === 0 || asked.some((word) => text.includes(word));
          })
          .map((entry) => ({
            name: entry.name,
            sentence: entry.sentence,
            can_be_shown: entry.can_be_shown,
            params: entry.params,
            ...(screen !== undefined || asked.length > 0 ? { marks: entry.marks } : {}),
          }));
        const { screens: manifest, ...others } = found.data;
        return {
          answer: ok(
            {
              ...others,
              ...(manifest === undefined ? {} : { hash: at(manifest, 'hash'), screens }),
              ...gaps({ missing: found.missing, shortened: [] }),
            },
            found.extras,
          ),
        };
      },
    }),
    defineTool({
      name: 'gui_show',
      title: 'Show a screen to the person',
      effect: 'write',
      outward: false,
      operations: ['gui.link_set', 'gui.intent_send'],
      description:
        'Brings the page that the person has open to a screen, so that they see the work. Pass "show.while" or "show.result" of an answer. It moves only while the person is idle. "Not shown" is no failure: carry on, do not try again, and give the person the link.',
      input: z.strictObject({
        screen: screenField,
        params: paramsField,
        ...viewField,
        marks: marksSchema.optional().describe('Marks to draw when the screen is open.'),
        ...keyField,
        ...sizeFields,
      }),
      notRun: (host, input, refusal) => notShown(host, refusal, targetIn(server, input)),
      async run(run, { screen, params, view_id, marks }) {
        const entry = screenOf(server, screen);
        if (entry === undefined) {
          return shownResult(run.host, { word: 'not_found', why: noScreenText(server, screen) });
        }
        const wrong = wrongParam(entry, params);
        if (wrong !== undefined) {
          return { answer: refusedWith({ reason: 'invalid', field: 'params', next: { text: wrong } }) };
        }
        const target = { screen, params };
        if (!entry.can_be_shown) {
          return shownResult(
            run.host,
            { word: 'forbidden', why: 'an agent may not show this screen' },
            target,
          );
        }
        const linked = await link(run, view_id);
        if (linked.status === 'refused') return shownBy(run, linked, target);
        const shown = await send(run, { kind: 'show', screen, params, ...given({ view_id }) }, 'show');
        if (marks === undefined || saidOf(shown).word !== 'ok') return shownBy(run, shown, target);
        const marked = await send(run, { kind: 'mark', marks, ...given({ view_id }) }, 'mark').catch(
          (error: unknown) => {
            run.signal.throwIfAborted();
            run.host.fault(error, run.tool);
            return undefined;
          },
        );
        const said = marked === undefined ? failedInside : saidOf(marked);
        if (marked !== undefined && said.word === 'ok') return shownBy(run, marked, target);
        const { show } = shownResult(run.host, said, target).answer;
        return {
          answer: ok(
            {
              shown: true,
              ...(said.word === undefined ? {} : { answer: said.word }),
              ...(said.reason === undefined ? {} : { reason: said.reason }),
              text: `The screen is shown. The marks are not: ${whyOf(said)}. Carry on.`,
            },
            show === undefined ? {} : { show },
          ),
        };
      },
    }),
    defineTool({
      name: 'gui_state',
      title: 'See what the person sees',
      effect: 'read',
      outward: false,
      operations: ['gui.view_state_get', 'gui.link_set', 'gui.intent_send'],
      description: `Returns what the person's open page shows: ${reading}. Text that came from outside is marked as data. With "look" the page is asked anew, and without it the answer is what the page last said.`,
      input: z.strictObject({
        ...viewField,
        look: z.boolean().default(false).describe('Ask the page now. It needs a login that may show things.'),
        ...sizeFields,
      }),
      // Without "look" it is a read like any other.
      notRun: (host, input, refusal) => (at(input, 'look') === true ? notShown(host, refusal) : undefined),
      async run(run, { view_id, look }) {
        if (!look) {
          const asked = given({ view_id });
          const answer = admin
            ? await run.admin('gui.view_state_get', asked, run.size)
            : await run.main('gui.view_state_get', asked, run.size);
          return { answer, cut: true };
        }
        const linked = await link(run, view_id);
        if (linked.status === 'refused') return shownBy(run, linked, lastScreen(server, linked));
        const seen = await send(run, { kind: 'look', ...given({ view_id }) }, 'look');
        if (saidOf(seen).word !== 'ok') return shownBy(run, seen, lastScreen(server, seen, linked));
        return { answer: ok(dataOf(seen), extrasOf([seen])) };
      },
    }),
    defineTool({
      name: 'gui_mark',
      title: 'Point at something in the page',
      effect: 'write',
      outward: false,
      operations: ['gui.link_set', 'gui.intent_send'],
      description: `Draws marks over the page that the person has open, or clears yours. A mark points and presses nothing. ${marksPerCall} marks a call at most. For each mark the answer says whether its place was found.`,
      input: z.strictObject({
        ...viewField,
        marks: marksSchema.optional(),
        clear: z
          .boolean()
          .default(false)
          .describe('Remove your marks first. Without "marks" it only clears.'),
        ...keyField,
        ...sizeFields,
      }),
      notRun: (host, _input, refusal) => notShown(host, refusal),
      async run(run, { view_id, marks, clear }) {
        if (marks === undefined && !clear) {
          return {
            answer: refusedWith({
              reason: 'invalid',
              field: 'marks',
              next: { text: 'Give "marks", or "clear": true.' },
            }),
          };
        }
        const linked = await link(run, view_id);
        const told = (answer: Answer<unknown>) => shownBy(run, answer, lastScreen(server, answer, linked));
        if (linked.status === 'refused') return told(linked);
        if (clear) {
          const cleared = await send(run, { kind: 'clear', ...given({ view_id }) }, 'clear');
          if (marks === undefined || saidOf(cleared).word !== 'ok') return told(cleared);
        }
        return told(await send(run, { kind: 'mark', marks, ...given({ view_id }) }, 'mark'));
      },
    }),
    defineTool({
      name: 'open_gui',
      title: 'Make a link to a screen',
      effect: 'read',
      outward: false,
      operations: ['gui.manifest'],
      description:
        'Builds the link to a screen of the app, for the person to open themselves. It moves nothing. Use it when nothing can be shown, or to end a reply with the place of the result.',
      input: z.strictObject({ screen: screenField, params: paramsField, ...sizeFields }),
      async run(run, { screen, params }) {
        const read = admin ? await run.admin('gui.manifest', {}) : await run.main('gui.manifest', {});
        if (read.status === 'refused') return { answer: read };
        const entry = screenOf(server, screen);
        if (entry === undefined) return noSuchScreen(server, screen);
        const wrong = wrongParam(entry, params);
        const address = linkTo(server, run.host.origin, { screen, params });
        if (wrong !== undefined || address === undefined) {
          return {
            answer: refusedWith({
              reason: 'invalid',
              field: 'params',
              next: { text: wrong ?? `${screen} has no address of its own.` },
            }),
          };
        }
        const show = showFor(server, run.host.origin, { result: { screen, params } });
        return {
          answer: ok({ link: address, sentence: entry.sentence }, show === undefined ? {} : { show }),
        };
      },
    }),
  ];
}
