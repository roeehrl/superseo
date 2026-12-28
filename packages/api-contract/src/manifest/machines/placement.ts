/** Placement: chapter 21 section 9, with section 22 and chapter 28. */
import { z } from 'zod';
import type { KeyedMachine } from './shape.a.ts';
import type { MachineState } from './shape.b.ts';

export const placementStates = [
  {
    key: 'recorded',
    meaning: 'It was sent, or the person said they posted it. Nobody has seen it yet',
    seen: '`Placements`: "posted, not seen live yet". `Main`: "Remind me"',
  },
  {
    key: 'live',
    meaning: 'The Listener saw it, or the person said so',
    seen: '`Placements`: "seen live", with when and by whom',
  },
  {
    key: 'not_found',
    meaning: 'Looked for and not found',
    seen: '`Placements`: "we could not see it", and a task that asks whether the address is right',
  },
  {
    key: 'removed',
    meaning: 'It was live and is gone',
    seen: '`Placements`: "removed", with the date. `Accounts` shows the mark on the account',
  },
] as const satisfies readonly MachineState[];

export const placementStateSchema = z.enum(placementStates.map((state) => state.key));
export type PlacementState = z.infer<typeof placementStateSchema>;

export const placementMachine = {
  record: 'Placement',
  table: 'placements',
  state_column: 'state',
  initial: 'recorded',
  states: placementStates,
  transitions: [
    {
      key: 'record',
      from: [],
      to: ['recorded'],
      cause: 'The sender finished, or the person pressed "I posted it" with the address',
      who: ['sender', 'member'],
      operations: ['placement.record'],
      events: ['placement.recorded'],
      refused_when: [
        "The address is not on the venue's host",
        'The address is already a placement',
        'No task is named',
      ],
      note: 'When the Listener finds a by-hand post nobody reported, the placement is recorded as seen by the Listener (13 §5.8)',
      source: '21 §9 row 1',
    },
    {
      key: 'verify',
      from: ['recorded', 'not_found'],
      to: ['live'],
      cause: 'A live check found it, or a person says it is there',
      who: ['supervisor', 'member'],
      operations: ['placement.verify'],
      events: ['placement.live'],
      refused_when: ['A supervisor gives no evidence: a capture, or the address read back'],
      source: '21 §9 row 2',
    },
    {
      key: 'not_found',
      from: ['recorded'],
      to: ['not_found'],
      cause: 'Four checks over 48 hours found nothing',
      who: ['job'],
      operations: [],
      timers: ['live_checks'],
      events: ['placement.not_found'],
      refused_when: [],
      source: '21 §9 row 3',
    },
    {
      key: 'remove',
      from: ['live'],
      to: ['removed'],
      cause: 'Two checks a day apart no longer find it, or a person says so',
      who: ['job', 'member'],
      operations: ['placement.removal_record'],
      timers: ['removal_confirmed'],
      events: ['placement.removed'],
      refused_when: [],
      note: 'A job that learns of the removal from the place itself records it at once (19 §25 step 11)',
      source: '21 §9 row 4',
    },
    // 21 section 9: a pull request is `removed` when it is closed without a merge. It was never live.
    {
      key: 'pull_request_closed',
      from: ['recorded', 'not_found'],
      to: ['removed'],
      cause: 'Its pull request was closed without a merge, or closed for a newer one',
      who: ['job', 'provider'],
      operations: [],
      events: ['placement.removed'],
      refused_when: [],
      derived: true,
      source: '21 §9, 09 §5.3',
    },
    {
      key: 'found_again',
      from: ['removed'],
      to: ['live'],
      cause: 'A later check finds it again',
      who: ['job'],
      operations: [],
      timers: ['live_checks'],
      events: ['placement.live'],
      refused_when: [],
      source: '21 §9 row 5',
    },
  ],
  events: ['placement.recorded', 'placement.live', 'placement.not_found', 'placement.removed'],
  kept: [
    {
      key: 'check_now',
      in: ['recorded', 'live', 'not_found', 'removed'],
      cause: 'A person or an agent asks for a live check now',
      operations: ['placement.check'],
      events: [],
      source: '21 §9',
    },
  ],
  timers: [
    {
      key: 'live_checks',
      field: null,
      starts: 'The placement was recorded',
      value: '10 minutes, 2 hours, 24 hours and 48 hours, then day 7 and day 28',
      lasts: { unit: 'minute', counts: [10, 120, 1440, 2880, 10080, 40320] },
      result:
        'The place is read for the post: `live` when it is found. `not_found` when the first four, over 48 hours, found nothing',
      setting: null,
      events: ['placement.live', 'placement.not_found'],
      status: 'proposed',
      source: '21 §9 and §22',
    },
    {
      key: 'removal_confirmed',
      field: null,
      starts: 'A check no longer finds a live placement',
      value: 'A day, between two checks',
      lasts: { unit: 'day', counts: [1] },
      result: '`removed`, when the second check does not find it either',
      setting: null,
      events: ['placement.removed'],
      status: 'proposed',
      source: '21 §9',
    },
  ],
  decision: null,
  rules: [
    "Live checks run 10 minutes, 2 hours, 24 hours and 48 hours after recording, then on day 7 and day 28. `placement.check` asks for one now. A check reads through the venue's API, a fetch, or the browser, whichever is the cheapest that works (04 §3).",
    "A removal starts a check of the venue's rulebook entry and of the account's standing (16 §12). It still counts against pacing.",
    "A pull request is a placement too (09 §3). It is `recorded` when opened, `live` when it is merged and the page was fetched, and `removed` when it is closed without a merge. `pr_state` holds GitHub's own word.",
    'A send the provider refused records no placement (21 §4).',
  ],
  note: 'A pull request is a placement too: `recorded` when opened, `live` when merged and the page was fetched, `removed` when closed without a merge (09 §3).',
  source: '21 §9',
} as const satisfies KeyedMachine<PlacementState>;

export type PlacementTransition = (typeof placementMachine)['transitions'][number]['key'];
