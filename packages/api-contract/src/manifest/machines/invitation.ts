/** Invitation. The values are in chapter 27 section 2, the operations in chapter 20. */
import { z } from 'zod';
import { timer } from '../timers.ts';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const invitationStates = [
  {
    key: 'open',
    meaning: 'It was sent and is not taken up',
    seen: '`Settings`: open invitations',
  },
  {
    key: 'accepted',
    meaning: 'The invited person joined',
    seen: '`Settings`: the person is a member',
    end: true,
  },
  {
    key: 'cancelled',
    meaning: 'An admin withdrew it',
    seen: '`Settings`: it leaves the list',
    end: true,
  },
  {
    key: 'expired',
    meaning: '7 days passed',
    seen: null,
    end: true,
  },
] as const satisfies readonly MachineState[];

export const invitationStateSchema = z.enum(invitationStates.map((state) => state.key));
export type InvitationState = z.infer<typeof invitationStateSchema>;

/** `invitations.state`. */
export const invitationMachine = {
  record: 'Invitation',
  table: 'invitations',
  state_column: 'state',
  initial: 'open',
  states: invitationStates,
  transitions: [
    {
      from: [],
      to: ['open'],
      cause:
        'An admin invites a person by email with a role, or the platform invites the first owner of a new organization',
      who: ['person_only', 'platform_admin'],
      who_when: 'The person is an admin of the organization',
      operations: ['member.invite', 'customer.invite'],
      events: [],
      refused_when: ['The caller is an agent, for `member.invite`'],
      derived: true,
      source: '20, 27 §2',
    },
    {
      from: ['open'],
      to: ['open'],
      cause:
        'An admin sends it again, to the same address with the same role. The earlier link stops working',
      who: ['person_only'],
      who_when: 'The person is an admin of the organization',
      operations: ['member.invite_resend'],
      events: [],
      refused_when: ['The caller is an agent'],
      derived: true,
      source: '20',
    },
    {
      from: ['open'],
      to: ['accepted'],
      cause: 'The invited person accepts it under their own session',
      who: ['person_only'],
      operations: ['member.invite_accept'],
      events: [],
      refused_when: ['The caller is an agent', 'The session is not that of the invited address'],
      derived: true,
      source: '20, 24 §4',
    },
    {
      from: ['open'],
      to: ['cancelled'],
      cause: 'An admin withdraws it',
      who: ['person_only'],
      who_when: 'The person is an admin of the organization',
      operations: ['member.invite_cancel'],
      events: [],
      refused_when: ['The caller is an agent'],
      derived: true,
      source: '20',
    },
    {
      from: ['open'],
      to: ['cancelled'],
      // 20 section 4: `customer.invite` is open to agents, and it is the way to invite a first owner again.
      cause:
        'The platform invites the first owner of an organization again. The link that was sent before stops working',
      who: ['platform_admin'],
      operations: ['customer.invite'],
      events: [],
      refused_when: ['The first owner came'],
      derived: true,
      source: '20',
    },
    {
      from: ['open'],
      to: ['expired'],
      cause: '`expires_at` passes',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '27 §2',
    },
  ],
  events: [],
  timers: [timer('invitation_expiry')],
  note: 'No chapter gives a table of changes or names an event.',
  source: '27 §2, 24 §4',
} as const satisfies RecordMachine<InvitationState>;
