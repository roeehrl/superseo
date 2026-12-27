/**
 * What the models answered in one run of a suite, kept as it comes. The runner of `@superseo/llm` works a suite in
 * one go, and a worker may stop in the middle of it. The second run of the job asks the same questions in the same
 * order, gets the answers that were paid for from here, and goes on where the first one stopped. What they cost
 * counts again, so the ceiling of the run holds over all of its tries.
 *
 * It is one file of the platform, gone when the run is finished.
 */
import { createHash } from 'node:crypto';
import type { FileStore } from '@superseo/api-contract/ports';
import { CallFailed, type ModelCall, type ModelLayer, type ModelResult, type Placement } from '@superseo/llm';

/** Failures that are the model's own answer. After any other the question is asked again. */
const answers = ['invalid_output', 'refused', 'too_long', 'timeout'] as const;
type AnswerKind = (typeof answers)[number];
export const isAnswer = (kind: string): kind is AnswerKind => (answers as readonly string[]).includes(kind);

type Kept =
  | { readonly result: ModelResult }
  | {
      readonly failed: {
        readonly kind: AnswerKind;
        readonly message: string;
        readonly costMicros: number;
        readonly callId: string | null;
      };
    };

export interface Journal {
  /** The layer that answers from the journal where it can. */
  readonly layer: ModelLayer;
  readonly answered: () => number;
  forget(): Promise<void>;
}

const keyOf = (runId: string): string => `platform/evaluations/${runId}/answers.json`;

/** The word of a fence and the hour in it are new each time, and are no part of the question. */
const withoutFences = (text: string): string => text.replaceAll(/<<(outside|end) [^>\n]*>>/g, '<<$1>>');

function questionOf(call: ModelCall, placement: Placement | undefined): string {
  const { task, system, messages, tools = [], notProviders = [], effort = null, output } = call;
  const asked = JSON.stringify([
    task,
    placement?.pair ?? null,
    system.map(({ text }) => text),
    messages,
    tools.map(({ name }) => name),
    output?.schema ?? null,
    notProviders,
    effort,
  ]);
  return createHash('sha256').update(withoutFences(asked)).digest('base64url');
}

async function read(files: FileStore, key: string): Promise<Map<string, Kept>> {
  const file = await files.get(key);
  if (file === null) return new Map();
  const chunks: Uint8Array[] = [];
  for await (const chunk of file.body) chunks.push(chunk);
  return new Map(JSON.parse(Buffer.concat(chunks).toString('utf8')) as [string, Kept][]);
}

/** The layer is a parameter, so that a test sees which questions really went out. */
export async function openJournal(
  { files, layer }: { readonly files: FileStore; readonly layer: ModelLayer },
  runId: string,
): Promise<Journal> {
  const key = keyOf(runId);
  const kept = await read(files, key);
  const asked = new Map<string, number>();
  let writing: Promise<unknown> = Promise.resolve();
  let next: Promise<void> | null = null;

  /** Several answers that come while one is written go into the next writing together. */
  function save(): Promise<void> {
    next ??= writing.then(async () => {
      next = null;
      const body = Buffer.from(JSON.stringify([...kept]));
      writing = files.put({ key, body, content_type: 'application/json' });
      await writing;
    });
    return next;
  }

  async function call<Output>(one: ModelCall<Output>, placement?: Placement): Promise<ModelResult<Output>> {
    const question = questionOf(one, placement);
    // A case is asked three times over, and each time is an answer of its own.
    const nth = asked.get(question) ?? 0;
    asked.set(question, nth + 1);
    const place = `${question}:${nth}`;
    const before = kept.get(place);
    if (before !== undefined && 'failed' in before) {
      const { kind, message, costMicros, callId } = before.failed;
      throw new CallFailed(kind, message, { costMicros, callId, callAt: null });
    }
    if (before !== undefined) {
      const { callAt, ...result } = before.result as ModelResult<Output>;
      return { ...result, output: result.output, callAt: new Date(callAt) };
    }
    try {
      const result = await layer.call(one, placement);
      // Only a conversation with tools goes on from what was said, and only then it is kept again.
      const isOver = result.toolCalls.length === 0;
      kept.set(place, { result: isOver ? { ...result, history: [] } : result });
      await save();
      return result;
    } catch (error) {
      if (error instanceof CallFailed && isAnswer(error.kind)) {
        const { kind, message, costMicros, callId } = error;
        kept.set(place, { failed: { kind, message, costMicros, callId } });
        await save();
      }
      throw error;
    }
  }

  return {
    layer: { ...layer, call },
    answered: () => kept.size,
    async forget() {
      await writing;
      await files.remove(key);
    },
  };
}
