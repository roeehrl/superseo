/** Asset. Chapter 21 section 25, owned by chapter 11 sections 3 and 5.5. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const assetStates = [
  {
    key: 'current',
    meaning: 'It shows the product as it is',
    seen: null,
  },
  {
    key: 'needs_update',
    meaning: 'A release changed a screen that it shows',
    seen: null,
  },
  {
    key: 'missing',
    meaning: 'The capture plan asks for it and there is no file',
    seen: null,
  },
] as const satisfies readonly MachineState[];

export const assetStateSchema = z.enum(assetStates.map((state) => state.key));
export type AssetState = z.infer<typeof assetStateSchema>;

/** `assets.state`. */
export const assetMachine = {
  record: 'Asset',
  table: 'assets',
  state_column: 'state',
  initial: 'current',
  states: assetStates,
  transitions: [
    {
      from: [],
      to: ['current'],
      cause: 'An uploaded or captured asset is registered, and the demo-data check runs on it',
      who: ['member', 'supervisor'],
      operations: ['asset.save'],
      events: [],
      refused_when: [],
      derived: true,
      source: '20, 11 §5.5',
    },
    {
      from: [],
      to: ['missing'],
      cause: 'The capture plan asks for a store size or language that has no file',
      who: ['job', 'member'],
      operations: ['asset.capture_plan_save'],
      events: [],
      refused_when: [],
      derived: true,
      note: 'The chapter lists `missing` and gives no sentence for it. The capture plan is what says that an asset must exist',
      source: '11 §5.5',
    },
    {
      from: ['current'],
      to: ['needs_update'],
      cause: 'A release changed a screen that it shows',
      who: ['supervisor'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      note: 'The Auditor marks it, and the supervisor records it',
      source: '11 §5.5',
    },
    {
      from: ['needs_update', 'missing'],
      to: ['current'],
      cause: 'A new file is registered',
      who: ['member', 'supervisor'],
      operations: ['asset.save'],
      events: [],
      refused_when: [],
      derived: true,
      source: '11 §5.5',
    },
    {
      from: ['current', 'needs_update'],
      to: ['missing'],
      cause: 'It is removed while the capture plan still asks for it',
      who: ['member'],
      operations: ['asset.remove'],
      events: [],
      refused_when: ['A waiting draft uses it', 'Called without `confirm: true`'],
      derived: true,
      source: '20, 11 §5.5',
    },
  ],
  events: [],
  timers: [],
  rules: [
    'An asset that failed the demo-data check, or was not checked, can be used by no draft in any engine (11 §5.5). The check is a row of `guardrail_checks` and not a state of the asset.',
  ],
  note: 'No chapter names an event for an asset.',
  source: '21 §25 row 8, 11 §3',
} as const satisfies RecordMachine<AssetState>;
