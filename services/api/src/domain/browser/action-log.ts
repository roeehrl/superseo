/**
 * `recordings.action_log` and `recordings.gaps`: what the broker writes, line by line. The answer shows a
 * line without `element`, which a page wrote, without `once`, the key of a write, and without what the platform
 * itself noted of a write whose end was unknown (`settling.ts`).
 */
import { browserActionSchema, browserSessionFullSchema } from '@superseo/api-contract/ops/main/browser';
import { z } from 'zod';

// What a line has beyond these is left out, and never a fault: it is the platform's own note.
const heldShape = browserActionSchema
  .extend({
    /** The name of the element as the page gives it. Null for a step with none, and for every secret. */
    element: z.string().nullable().default(null),
    /** The key of the write that it did, so that the same one is never done again. */
    once: z.string().nullable().default(null),
  })
  .strip();
/** What the platform itself notes beside it. No answer has it (`settling.ts`). */
const wholeShape = heldShape.extend({
  /** Of a write whose end nobody knows: what it was about, for the records that are made when a person has said it. */
  write: z
    .object({
      approval_id: z.uuid().nullable(),
      draft_version_id: z.uuid().nullable(),
      /** It put a text on the page and pressed a control, which is a post. */
      submits: z.boolean(),
    })
    .nullable()
    .default(null),
  /** What the person said who looked on the site. */
  settled: z.enum(['sent', 'not_sent']).nullable().default(null),
});

/**
 * The shape of one line in the column. The text is that of a released write and of nothing else (24 section
 * 10): it is dropped from a line that has no key of a write, or that is not a step of the agent, whoever sent it.
 */
const withoutOtherText = <Line extends z.output<typeof heldShape>>(line: Line): Line => {
  const isWrite =
    line.by === 'agent' && (line.what === 'type' || line.what === 'press') && line.once !== null;
  return isWrite ? line : { ...line, text: null };
};
export const actionLineSchema = heldShape.transform(withoutOtherText);
export type ActionLine = z.output<typeof actionLineSchema>;
export const wholeLineSchema = wholeShape.transform(withoutOtherText);
export type WholeLine = z.output<typeof wholeLineSchema>;

const logSchema = z.object({
  action_log: z.array(actionLineSchema),
  gaps: browserSessionFullSchema.shape.gaps,
});

const wholeLogSchema = logSchema.extend({ action_log: z.array(wholeLineSchema) });

/** The log as the column has it, for what writes it back. */
export function readWholeLog(recording: { action_log: unknown; gaps: unknown }) {
  const { action_log, gaps } = wholeLogSchema.parse(recording);
  return { actions: action_log, gaps };
}

/** The log of a session. A session with no recording yet has done nothing. */
export function readLog(recording: { action_log: unknown; gaps: unknown } | undefined) {
  const { action_log, gaps } = logSchema.parse(recording ?? { action_log: [], gaps: [] });
  return { actions: action_log, gaps };
}

/** The page that the session is on: the address of its last step that was done. Null before the first one. */
export const lastPage = (actions: readonly ActionLine[]): string | null =>
  actions.findLast(({ address, outcome }) => address !== null && outcome === 'done')?.address ?? null;
