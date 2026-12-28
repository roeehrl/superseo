/** What the parts of this screen share about jobs, queues and switches. */
import type { DataOf } from '@superseo/screens/define';
import type { State } from '@superseo/ui';

export type Stats = DataOf<'admin', 'job.stats'>;
export type QueueStats = Stats['queues'][number];
export type JobList = DataOf<'admin', 'job.list'>;
export type Job = JobList['items'][number];
export type Notifier = JobList['notifier'];
export type Unreached = Notifier['reached_nobody'][number];
export type JobDetail = DataOf<'admin', 'job.get'>;
export type SwitchState = DataOf<'admin', 'kill.list'>['switches'][number];
export type Workers = DataOf<'admin', 'worker.list'>;
export type Worker = Workers['workers'][number];
export type Schedule = DataOf<'admin', 'job.schedule_list'>['schedules'][number];

export const jobStateWords = {
  waiting: 'adminOperations.state.waiting',
  scheduled: 'adminOperations.state.scheduled',
  running: 'adminOperations.state.running',
  retrying: 'adminOperations.state.retrying',
  failed: 'adminOperations.state.failed',
} as const satisfies Record<Job['state'], string>;

export const jobColours = {
  waiting: 'plain',
  scheduled: 'plain',
  running: 'sea',
  retrying: 'watch',
  failed: 'foul',
} as const satisfies Record<Job['state'], State>;

export const channelWords = {
  in_app: 'adminOperations.channel.in_app',
  push: 'adminOperations.channel.push',
  email: 'adminOperations.channel.email',
  digest: 'adminOperations.channel.digest',
} as const satisfies Record<Unreached['channels_failed'][number], string>;

/** The readings that a change of a job makes old. The platform has no event for its jobs. */
export const jobReadings = ['job.list', 'job.get', 'job.stats'] as const;

/** Between two things of a line. */
export const dot = ' · ';

/** A change of an organization's job names the organization. One of the platform itself names none. */
export const aboutOrg = (org_id: string | null) => (org_id === null ? {} : { org_id });

/** How long it has been, at the moment of the reading and not of the page. */
export const since = (from: string, until: string): number =>
  Math.max(0, Date.parse(until) - Date.parse(from));

export const isBlank = (text: string | undefined): boolean => (text ?? '').trim() === '';
