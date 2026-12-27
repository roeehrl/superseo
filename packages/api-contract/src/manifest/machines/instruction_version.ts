/** Version of one of an organization's instruction layers. Chapter 21 section 25, owned by chapter 16 section 8. */
import { z } from 'zod';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const instructionVersionStates = [
  {
    key: 'draft',
    meaning: 'It changes no run',
    seen: null,
  },
  {
    key: 'current',
    meaning: 'Runs that start after it use it',
    seen: null,
  },
  {
    key: 'superseded',
    meaning: 'A later version took its place',
    seen: null,
  },
] as const satisfies readonly MachineState[];

export const instructionVersionStateSchema = z.enum(instructionVersionStates.map((state) => state.key));
export type InstructionVersionState = z.infer<typeof instructionVersionStateSchema>;

/** `instruction_versions.state`. */
export const instructionVersionMachine = {
  record: "Version of one of an organization's instruction layers",
  table: 'instruction_versions',
  state_column: 'state',
  initial: 'draft',
  states: instructionVersionStates,
  transitions: [
    {
      from: [],
      to: ['draft'],
      cause: 'A new version of a layer is saved',
      who: ['member'],
      // The role layer of an own subagent type is saved with the type (22 section 15).
      operations: ['instruction.save', 'agent.type_save'],
      events: [],
      refused_when: ['It conflicts with a locked layer or a rulebook entry'],
      derived: true,
      source: '21 §25 row 17, 16 §8',
    },
    {
      from: [],
      to: ['draft'],
      cause:
        'A lesson is proposed, and three saved cases read its layer. They are run on its version before anybody decides',
      who: ['supervisor', 'member'],
      operations: ['lesson.propose'],
      events: [],
      refused_when: [],
      derived: true,
      source: '16 §8 step 3',
    },
    {
      from: [],
      to: ['current'],
      cause: 'A lesson is applied. Its version is made and becomes current in one step',
      who: ['member', 'job'],
      who_when: 'The job for a lesson applied by default or with `lesson_review` on `auto`',
      operations: ['lesson.accept'],
      events: ['lesson.applied'],
      refused_when: ['It conflicts with a locked layer or a rulebook entry'],
      derived: true,
      source: '21 §25 row 17, 16 §8',
    },
    {
      from: ['draft'],
      to: ['current'],
      cause: 'An admin makes it current. The version before it becomes `superseded`',
      who: ['admin'],
      operations: ['instruction.activate'],
      events: [],
      refused_when: ['Called without `confirm: true`'],
      derived: true,
      source: '21 §25 row 17, 16 §8',
    },
    {
      from: ['draft'],
      to: ['current'],
      cause: 'The lesson behind it is applied, and no other version came into force since it was tested',
      who: ['member', 'job'],
      who_when: 'The job for a lesson applied by default or with `lesson_review` on `auto`',
      operations: ['lesson.accept'],
      events: [],
      refused_when: ['It conflicts with a locked layer or a rulebook entry'],
      derived: true,
      source: '21 §25 row 17, 16 §8',
    },
    {
      from: ['current'],
      to: ['superseded'],
      cause: 'Another version becomes current',
      who: ['admin', 'member', 'job'],
      operations: ['instruction.activate', 'instruction.rollback', 'lesson.accept', 'lesson.rollback'],
      events: [],
      refused_when: [],
      derived: true,
      source: '21 §25 row 17, 16 §8',
    },
    {
      from: ['current'],
      to: ['superseded'],
      cause: 'A person undoes a lesson that was applied without them. A version without it becomes current',
      who: ['member'],
      operations: ['decision.undo'],
      events: [],
      refused_when: [],
      derived: true,
      source: '21 §20, 16 §8',
    },
    {
      from: ['superseded'],
      to: ['current'],
      cause: 'It is made current again',
      // A member's: it was in force before (18b section 2.4, and the role of its line in chapter 20).
      who: ['member'],
      operations: ['instruction.rollback'],
      events: [],
      refused_when: ['It was never current before'],
      derived: true,
      source: '21 §25 row 17, 16 §8',
    },
  ],
  events: ['lesson.applied'],
  timers: [],
  rules: [
    "A person's own edit of a layer has no default: a draft stays a draft until an admin makes it current (16 §8).",
    '`lesson.rollback` makes a new version without the item. History is kept (16 §8).',
  ],
  note: 'No chapter names an event for an instruction version.',
  source: '21 §25 row 17, 16 §8',
} as const satisfies RecordMachine<InstructionVersionState>;
