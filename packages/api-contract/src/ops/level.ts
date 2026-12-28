/** The observability filter. Chapter 05 section 4, chapter 16 section 13, chapter 23 section 20. */
import type { z } from 'zod';
import {
  type ObservabilityLevel,
  type ObservabilitySubject,
  observabilityLevel,
  observabilityLevelSchema,
} from '../manifest/guardrails.ts';
import type { placeholderSchema } from '../primitives/answer.ts';
import { mapTagged } from './walk.ts';

export type Placeholder = z.infer<typeof placeholderSchema>;

export interface LevelSettings {
  level_ceiling: ObservabilityLevel;
  level_ceiling_overrides: Readonly<Record<string, unknown>>;
  /** Null: the organization follows the ceiling. */
  level_own: ObservabilityLevel | null;
  level_own_overrides: Readonly<Record<string, unknown>>;
}

const rank = (level: ObservabilityLevel): number => observabilityLevel(level).rank;
const lower = (a: ObservabilityLevel, b: ObservabilityLevel): ObservabilityLevel =>
  rank(a) <= rank(b) ? a : b;

/** The ceiling the platform set for one subject. */
export function ceilingOf(settings: LevelSettings, subject: ObservabilitySubject): ObservabilityLevel {
  const own = observabilityLevelSchema.safeParse(settings.level_ceiling_overrides[subject]);
  return own.success ? own.data : settings.level_ceiling;
}

/** The level in force: the organization's own, and never above the ceiling. */
export function levelOf(settings: LevelSettings, subject: ObservabilitySubject): ObservabilityLevel {
  const ceiling = ceilingOf(settings, subject);
  const forSubject = observabilityLevelSchema.safeParse(settings.level_own_overrides[subject]);
  const chosen = forSubject.success ? forSubject.data : settings.level_own;
  return chosen === null ? ceiling : lower(chosen, ceiling);
}

/**
 * Replaces each marked block above the level by its labelled placeholder. `level` answers the level in force
 * for a subject.
 */
export function filterByLevel(
  output: z.ZodType,
  data: unknown,
  level: (subject: ObservabilitySubject) => ObservabilityLevel,
): { data: unknown; placeholder: Placeholder[] } {
  const hidden = new Map<string, Placeholder>();
  const filtered = mapTagged(output, data, (tag, value, record) => {
    if (tag.kind !== 'material') return value;
    const { rule } = tag;
    const subject = rule.of ? rule.of(record) : (rule.subject as ObservabilitySubject);
    if (subject === null || rank(level(subject)) >= rank(rule.level)) return value;
    const placeholder: Placeholder = { subject, level_needed: rule.level };
    hidden.set(`${subject}:${rule.level}`, placeholder);
    return placeholder;
  });
  return { data: filtered, placeholder: [...hidden.values()] };
}
