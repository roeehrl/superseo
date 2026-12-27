/** File: an export, an upload, a capture or an exported trace. The values are in chapter 27 section 17. */
import { z } from 'zod';
import { timer } from '../timers.ts';
import type { MachineState } from './shape.b.ts';
import type { RecordMachine } from './shape.c.ts';

const fileStates = [
  {
    key: 'preparing',
    meaning: 'A job is making it, or its upload is not finished',
    seen: '`Data`: "preparing"',
  },
  {
    key: 'ready',
    meaning: 'It can be downloaded',
    seen: '`Data`: Download',
  },
  {
    key: 'failed',
    meaning: 'It could not be made. No partial file is listed',
    seen: '`Data`: "failed", with Try again',
  },
  {
    key: 'deleted',
    meaning: 'Its content is gone',
    seen: null,
    end: true,
  },
] as const satisfies readonly MachineState[];

export const fileStateSchema = z.enum(fileStates.map((state) => state.key));
export type FileState = z.infer<typeof fileStateSchema>;

/** `files.state`. */
export const fileMachine = {
  record: 'File',
  table: 'files',
  state_column: 'state',
  initial: 'preparing',
  states: fileStates,
  transitions: [
    {
      from: [],
      to: ['preparing'],
      cause:
        'An export is started, by an admin or by its schedule, an upload starts, a capture runs, or a trace is exported',
      // An export of the platform's own audit log has no organization: `audit.export`, 20 section 4.
      who: ['admin', 'member', 'supervisor', 'platform_admin', 'job'],
      who_when: 'The job for an export on its schedule',
      operations: [
        'org.export_start',
        'org.export_schedule_set',
        'file.upload_start',
        'asset.capture_start',
        'run.trace_export',
        'audit.export',
      ],
      events: [],
      refused_when: [],
      derived: true,
      source: '27 §17, 20',
    },
    {
      from: ['preparing'],
      to: ['ready'],
      cause: 'The file is complete',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '27 §17',
    },
    {
      from: ['preparing'],
      to: ['failed'],
      cause: 'It could not be made',
      who: ['job'],
      operations: [],
      events: [],
      refused_when: [],
      derived: true,
      source: '27 §17, 18b',
    },
    {
      from: ['failed'],
      to: ['preparing'],
      cause: 'It is tried again',
      who: ['admin', 'member', 'job'],
      operations: ['org.export_start'],
      events: [],
      refused_when: [],
      derived: true,
      source: '18b',
    },
    {
      from: ['ready', 'failed'],
      to: ['deleted'],
      cause: 'An admin deletes it, or its `expires_at` passes',
      who: ['admin', 'job'],
      who_when: 'The job at `expires_at`',
      operations: ['file.delete'],
      events: [],
      refused_when: [],
      derived: true,
      source: '20, 27 §17',
    },
  ],
  events: [],
  timers: [timer('export_expiry'), timer('file_address')],
  rules: ['An upload or a capture stays as long as an asset uses it (27 §17).'],
  note: 'No chapter gives a table of changes or names an event.',
  source: '27 §17, 24 §2',
} as const satisfies RecordMachine<FileState>;
