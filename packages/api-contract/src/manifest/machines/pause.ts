/**
 * A pause. It is not a state: it lies over every machine, a record keeps its state, and the step that would
 * act waits (chapter 21 section 1). It has two events and no transitions. Chapter 21 section 25.1.
 */
import { z } from 'zod';
import type { AdminOperationName, MainOperationName } from '../../registry/index.ts';
import type { EventName } from '../events.ts';

interface PauseEntry {
  key: string;
  what: string;
  /** Where it is held. */
  stored_in: string;
  on: readonly (MainOperationName | AdminOperationName)[];
  off: readonly (MainOperationName | AdminOperationName)[];
  source: string;
}

/** What `pause.started` and `pause.ended` name as paused. */
export const pauses = [
  {
    key: 'agents',
    what: "The organization's runs",
    stored_in: 'org_settings.agents_paused',
    on: ['org.agents_pause'],
    off: ['org.agents_resume'],
    source: '21 §25.1, 27 §19',
  },
  {
    key: 'outbound',
    what: "The organization's outbound work",
    stored_in: 'org_settings.outbound_paused',
    on: ['org.outbound_pause'],
    off: ['org.outbound_resume'],
    source: '21 §25.1, 27 §19',
  },
  {
    key: 'product',
    what: 'One product. The event names it',
    stored_in: 'products.paused',
    on: ['product.pause'],
    off: ['product.resume'],
    source: '21 §25.1, 27 §19',
  },
  {
    key: 'platform',
    what: "A switch of the platform that stops this organization's work. The event names which kind of work",
    stored_in: 'feature_switches',
    on: [],
    off: [],
    source: '21 §25.1, 25 §12',
  },
] as const satisfies readonly PauseEntry[];

export const pauseSchema = z.enum(pauses.map((pause) => pause.key));
export type Pause = z.infer<typeof pauseSchema>;

export const pauseEvents = ['pause.started', 'pause.ended'] as const satisfies readonly EventName[];

const pauseByKey = new Map<string, PauseEntry>(pauses.map((entry) => [entry.key, entry]));

export function pause(key: Pause): PauseEntry {
  const entry = pauseByKey.get(key);
  if (entry === undefined) throw new Error(`Not in the manifest: ${key}`);
  return entry;
}
