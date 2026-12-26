/**
 * The assembled prompt. The order is the order of chapter 22 section 1.3, which is also the order of change:
 * what changes least comes first, so that a provider's cache holds it. A cache point stands after the layers 3,
 * 7 and 9 (22 section 16.2).
 */
import { instructionLayers } from '@superseo/api-contract/manifest/agents';
import type { ObservabilitySubject } from '@superseo/api-contract/manifest/guardrails';
import type { Message, SystemBlock } from '@superseo/llm';

/** One block of the prompt as it is stored in `run_content`: its layer, its subject and the exact text. */
export interface PromptBlock {
  readonly layer: number;
  readonly subject: ObservabilitySubject | null;
  readonly title: string;
  readonly text: string;
}

const cacheAfter = new Set<number>(
  instructionLayers.flatMap((layer) => (layer.cache_point_after ? [layer.number] : [])),
);

/** Tactics pulled in for a task are no layer. They stand in the reference data as a block of their own (16 §3). */
const written = ({ title, text }: PromptBlock): string => `# ${title}\n\n${text}`;

/** The layers 1 to 9 as the beginning that does not change in a run. */
export function systemOf(blocks: readonly PromptBlock[]): SystemBlock[] {
  const system: { text: string; layer: number }[] = [];
  for (const block of [...blocks].sort((a, b) => a.layer - b.layer)) {
    if (block.layer > 9) continue;
    const last = system.at(-1);
    if (last?.layer === block.layer) last.text += `\n\n${written(block)}`;
    else system.push({ layer: block.layer, text: written(block) });
  }
  // The point goes where the last layer of its stretch ends, also when a layer is empty for this run.
  const points = new Set(
    [...cacheAfter]
      .map((after) => system.findLastIndex(({ layer }) => layer <= after))
      .filter((at) => at >= 0),
  );
  return system.map(({ text }, index) => (points.has(index) ? { text, cache: true } : { text }));
}

export const closingOf = (blocks: readonly PromptBlock[]): string =>
  blocks
    .filter(({ layer }) => layer === 11)
    .map(written)
    .join('\n\n');

/** What the model is told first: the text from outside, the closing rules after it, and what to begin with. */
export function openingOf(blocks: readonly PromptBlock[], start: string): Message {
  const outside = blocks.filter(({ layer }) => layer === 10).map(({ text }) => text);
  const text = [...outside, closingOf(blocks), start].filter((part) => part !== '').join('\n\n');
  return { role: 'user', parts: [{ type: 'text', text }] };
}
