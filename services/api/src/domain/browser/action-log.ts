/**
 * `recordings.action_log` and `recordings.gaps`: what the broker writes, line by line. The answer shows a
 * line without `element`, which a page wrote, and without `once`, the key of a write.
 */
import { browserActionSchema, browserSessionFullSchema } from '@superseo/api-contract/ops/main/browser';
import { z } from 'zod';

const lineShape = browserActionSchema.extend({
  /** The name of the element as the page gives it. Null for a step with none, and for every secret. */
  element: z.string().nullable().default(null),
  /** The key of the write that it did, so that the same one is never done again. */
  once: z.string().nullable().default(null),
});

/**
 * The shape of one line in the column. The text is that of a released write and of nothing else (24 section
 * 10): it is dropped from a line that has no key of a write, or that is not a step of the agent, whoever sent it.
 */
export const actionLineSchema = lineShape.transform((line) => {
  const isWrite =
    line.by === 'agent' && (line.what === 'type' || line.what === 'press') && line.once !== null;
  return isWrite ? line : { ...line, text: null };
});
export type ActionLine = z.output<typeof actionLineSchema>;

const logSchema = z.object({
  action_log: z.array(actionLineSchema),
  gaps: browserSessionFullSchema.shape.gaps,
});

/** The log of a session. A session with no recording yet has done nothing. */
export function readLog(recording: { action_log: unknown; gaps: unknown } | undefined) {
  const { action_log, gaps } = logSchema.parse(recording ?? { action_log: [], gaps: [] });
  return { actions: action_log, gaps };
}

/** The page that the session is on: the address of its last step that was done. Null before the first one. */
export const lastPage = (actions: readonly ActionLine[]): string | null =>
  actions.findLast(({ address, outcome }) => address !== null && outcome === 'done')?.address ?? null;
