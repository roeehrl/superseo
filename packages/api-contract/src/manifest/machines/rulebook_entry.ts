/** A rulebook entry's own cycle. Chapter 21 sections 21 and 25.1, owned by chapter 16 section 12. */
import { z } from 'zod';
import { timer } from '../timers.ts';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const rulebookEntryStates = [
  {
    key: 'verified',
    meaning: 'It was checked, and its next check is ahead',
    seen: '`VenueDetail`, `Rulebook` and `AdminRulebook`: "verified"',
  },
  {
    key: 'due',
    meaning: 'Its check is due, or a member reported it',
    seen: '`AdminRulebook`: "due"',
  },
  {
    key: 'unverified',
    meaning:
      'It falls back to By hand and to Assisted draft until it is verified. Nothing is released there under a standing approval',
    seen: '`Rulebook`, `VenueDetail` and `AdminRulebook`: "unverified", and its row says what it falls back to',
  },
] as const satisfies readonly MachineState[];

export const rulebookEntryStateSchema = z.enum(rulebookEntryStates.map((state) => state.key));
export type RulebookEntryState = z.infer<typeof rulebookEntryStateSchema>;

/** `venues.verify_state`. */
export const rulebookEntryMachine = {
  record: 'Rulebook entry',
  table: 'venues',
  state_column: 'verify_state',
  initial: 'unverified',
  states: rulebookEntryStates,
  transitions: [
    {
      from: [],
      to: ['unverified'],
      cause:
        'A place with no entry gets a provisional one, with By hand and Assisted draft, and is queued for a check',
      who: ['job', 'platform_admin'],
      operations: ['venue.propose'],
      events: [],
      refused_when: [],
      derived: true,
      source: '13 §5.2 and §5.12',
    },
    {
      from: ['verified'],
      to: ['due'],
      cause: '`verify_every_days` passed, or a member reported that it looks wrong',
      who: ['job', 'member'],
      operations: ['venue.report'],
      events: ['venue.check_due'],
      refused_when: [],
      derived: true,
      note: 'It is also checked when a placement was removed or an account was warned there, when a finding names the place and when a dated change arrives',
      source: '21 §25.1, 16 §12',
    },
    {
      from: ['due', 'unverified'],
      to: ['verified'],
      cause: 'A check found nothing changed and stamped `last_verified_at`',
      who: ['job', 'platform_admin'],
      operations: ['venue.verify'],
      events: ['venue.verified'],
      refused_when: [],
      derived: true,
      note: 'The operation starts the check. A Researcher run does it',
      source: '21 §25.1, 16 §12',
    },
    {
      from: ['due', 'unverified'],
      to: ['due', 'unverified'],
      lands: 'same',
      cause:
        'A check found a change that tightens. It is applied at once as provisional, and waits for a platform admin',
      who: ['job'],
      operations: [],
      events: ['venue.provisional'],
      refused_when: [],
      derived: true,
      note: 'It raises the trip `rule_changed` (21 §8.1). A change that loosens is never applied by itself: it waits with no event',
      source: '21 §25.1, 16 §12',
    },
    {
      from: ['due', 'unverified'],
      to: ['verified'],
      cause:
        'A review closed with a proposed change applied to the entry. Waiting drafts for that place are checked again',
      who: ['platform_admin'],
      operations: ['venue.change_approve'],
      events: ['venue.changed', 'venue.verified'],
      refused_when: ['Called without `confirm: true`'],
      derived: true,
      source: '21 §25.1, 20',
    },
    {
      from: ['due', 'unverified'],
      to: ['verified'],
      cause: 'A review closed with the proposed change refused. A provisional tightening is undone',
      who: ['platform_admin'],
      operations: ['venue.change_reject'],
      events: ['venue.verified'],
      refused_when: [],
      derived: true,
      source: '21 §25.1, 20',
    },
    {
      from: ['verified', 'due'],
      to: ['unverified'],
      cause: 'Its rules could not be read, or its check is 14 days overdue',
      who: ['job'],
      operations: [],
      events: ['venue.unverified'],
      refused_when: [],
      derived: true,
      source: '21 §25.1, 16 §12',
    },
  ],
  events: ['venue.check_due', 'venue.verified', 'venue.provisional', 'venue.changed', 'venue.unverified'],
  timers: [timer('venue_verification'), timer('venue_overdue')],
  rules: [
    'A rulebook entry is a platform record, so its events are written once for the platform and once in every organization that has a product tied to that venue (21 §25.1).',
  ],
  note: 'Chapters 16 and 21 give the values, the causes and the events in sentences, and no table of changes.',
  source: '21 §21 and §25.1, 16 §12',
} as const satisfies RecordMachine<RulebookEntryState>;
