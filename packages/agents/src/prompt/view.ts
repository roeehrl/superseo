/**
 * What a level shows of a stored run. Chapter 16 section 13.2. The routes of `run` and `instruction` use it, so
 * the page, the connectors and an export show the same.
 */
import {
  type ObservabilityLevel,
  type ObservabilitySubject,
  observabilityLevel,
} from '@superseo/api-contract/manifest/guardrails';

/** The lowest level that sees a stored block in full, by its subject. */
export const fullLevel: Readonly<Record<ObservabilitySubject, ObservabilityLevel>> = {
  safety_layers: 'outcomes',
  run_trace: 'summaries',
  base_instructions: 'read',
  playbooks: 'read',
  shared_knowledge: 'read',
  platform_learning: 'full',
  evaluations: 'full',
  model_routes: 'full',
};

/** The subjects that show their stored summary one level lower. */
const summarized = new Set<ObservabilitySubject>(['base_instructions', 'playbooks', 'shared_knowledge']);

export type ContentView =
  | { readonly shows: 'full' }
  | { readonly shows: 'summary'; readonly level_needed: ObservabilityLevel }
  | { readonly shows: 'nothing'; readonly level_needed: ObservabilityLevel };

const rank = (level: ObservabilityLevel): number => observabilityLevel(level).rank;

/** `subject` is `run_content.subject`. Null is the organization's own, which every level shows. */
export function viewAt(subject: ObservabilitySubject | null, level: ObservabilityLevel): ContentView {
  if (subject === null) return { shows: 'full' };
  const needed = fullLevel[subject];
  if (rank(level) >= rank(needed)) return { shows: 'full' };
  if (summarized.has(subject) && rank(level) >= rank('summaries')) {
    return { shows: 'summary', level_needed: needed };
  }
  return { shows: 'nothing', level_needed: needed };
}
