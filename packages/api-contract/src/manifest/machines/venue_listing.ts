/** Listing in a place. Chapter 21 section 25, owned by chapter 10 sections 3 and 5.4. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const venueListingStates = [
  {
    key: 'absent',
    meaning: 'The product is not in the place',
    seen: null,
  },
  {
    key: 'submitted',
    meaning: 'An entry was sent and is not decided',
    seen: null,
  },
  {
    key: 'listed',
    meaning: 'The place shows the product',
    seen: null,
  },
  {
    key: 'rejected',
    meaning: "The place declined it, with the maintainer's reason",
    seen: null,
  },
  {
    key: 'out_of_date',
    meaning: 'What it shows differs from the fact sheet',
    seen: null,
  },
] as const satisfies readonly MachineState[];

export const venueListingStateSchema = z.enum(venueListingStates.map((state) => state.key));
export type VenueListingState = z.infer<typeof venueListingStateSchema>;

/** `venue_listings.state`. */
export const venueListingMachine = {
  record: 'Listing in a place',
  table: 'venue_listings',
  state_column: 'state',
  initial: 'absent',
  states: venueListingStates,
  transitions: [
    {
      from: [],
      to: ['absent'],
      cause: 'The place fits the product and does not show it',
      who: ['job', 'supervisor'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '10 §3',
    },
    {
      from: ['absent', 'rejected'],
      to: ['submitted'],
      cause: 'An entry was sent and its placement is recorded',
      who: ['member', 'sender'],
      who_when: 'The sender for an entry that left by the browser or an API',
      operations: ['placement.record'],
      events: ['placement.recorded'],
      refused_when: ["A declined entry is sent again and the place's maintainer did not ask for a change"],
      derived: true,
      source: '12 §5.4',
    },
    {
      from: ['absent', 'submitted', 'rejected'],
      to: ['listed'],
      cause: 'The place shows the product: the pull request was merged, or a check of the listing finds it',
      who: ['provider', 'job'],
      operations: ['venue.listing_check'],
      events: [],
      refused_when: [],
      derived: true,
      source: '12 §5.4, 10 §5.4',
    },
    {
      from: ['submitted'],
      to: ['rejected'],
      cause: "Closed without a merge, or refused, with the maintainer's reason",
      who: ['provider', 'job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '12 §5.4',
    },
    {
      from: ['listed'],
      to: ['out_of_date'],
      cause: 'What it shows differs from the fact sheet',
      who: ['job'],
      operations: ['venue.listing_check'],
      events: [],
      refused_when: [],
      derived: true,
      source: '10 §5.4',
    },
    {
      from: ['out_of_date'],
      to: ['listed'],
      cause: 'What it shows agrees with the fact sheet again',
      who: ['job'],
      operations: ['venue.listing_check'],
      events: [],
      refused_when: [],
      derived: true,
      source: '10 §5.4',
    },
    {
      from: ['listed', 'out_of_date'],
      to: ['absent'],
      cause: 'The place no longer shows the product',
      who: ['job'],
      operations: ['venue.listing_check'],
      events: [],
      refused_when: [],
      derived: true,
      note: 'It follows from the meaning of `absent`. The chapter does not spell it out',
      source: '10 §5.4',
    },
  ],
  events: ['placement.recorded'],
  timers: [],
  rules: [
    'One entry per place. A declined entry is not sent again unless the maintainer asked for a change (12 §5.4).',
  ],
  note: 'No chapter names an event for a listing. `placement.recorded` is the event of its placement.',
  source: '21 §25 row 6, 10 §3',
} as const satisfies RecordMachine<VenueListingState>;
