/** A product's tie to a venue. Chapter 21 section 25, owned by chapter 13 section 3. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const productVenueStates = [
  {
    key: 'watching',
    meaning: 'The place is listened to and nothing is posted',
    seen: null,
  },
  {
    key: 'active',
    meaning: 'Tasks may be made for it',
    seen: null,
  },
  {
    key: 'paused',
    meaning: 'No task is made for it for now',
    seen: null,
  },
  {
    key: 'closed',
    meaning: 'It is not used for this product, with the reason',
    seen: null,
  },
] as const satisfies readonly MachineState[];

export const productVenueStateSchema = z.enum(productVenueStates.map((state) => state.key));
export type ProductVenueState = z.infer<typeof productVenueStateSchema>;

/** `product_venues.state`. */
export const productVenueMachine = {
  record: "A product's tie to a venue",
  table: 'product_venues',
  state_column: 'state',
  initial: 'watching',
  states: productVenueStates,
  transitions: [
    {
      from: [],
      to: ['watching', 'active'],
      cause: 'The Researcher proposes the place with a fit and a reason, or a member adds it',
      who: ['supervisor', 'member', 'job'],
      note: 'A campaign that nobody answered is confirmed by the job, with its places (20, campaign.confirm; 21 §26)',
      operations: ['venue.product_set'],
      events: [],
      refused_when: [],
      derived: true,
      source: '13 §4, 20',
    },
    {
      from: ['watching', 'active', 'paused', 'closed'],
      to: ['watching', 'active', 'paused', 'closed'],
      lands: 'other',
      cause: 'The tie is set',
      who: ['member', 'supervisor', 'job'],
      operations: ['venue.product_set'],
      events: [],
      refused_when: [],
      derived: true,
      note: 'Closing it carries a reason (13 §3). The person accepts what the supervisor proposes, such as closing it after three dismissals for one reason (13 §5.1). The job sets it for a campaign that is confirmed by default (21 §26)',
      source: '20',
    },
  ],
  events: [],
  timers: [],
  note: '`venue.product_set` takes any of the four values. No chapter forbids a change between two of them, and none names an event.',
  source: '21 §25 row 12, 13 §3',
} as const satisfies RecordMachine<ProductVenueState>;
