/**
 * How a session ends when its broker says so, or when the broker is gone. Chapter 21 sections 14 and 14.1. Each
 * function is one step of the platform's own, in the transaction of its call, and bears being called twice.
 */
import { timer } from '@superseo/api-contract/manifest/timers';
import type { MachinePort, PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { recordingDays } from '../../files/kept.ts';
import { actOf, follow } from '../release/desk.ts';
import { localTime } from '../release/zone.ts';
import { nextTry } from './keep-alive.ts';
import type { SessionRow } from './records.ts';
import { noteCosts } from './runs.ts';
import { raiseSignIn } from './sign-ins.ts';

export interface Ending {
  readonly call: PortCall<Trx>;
  readonly machines: MachinePort<Trx>;
}

export type FailReason =
  | 'pass_refused'
  | 'profile_not_opened'
  | 'browser_not_started'
  | 'signed_out'
  | 'crashed'
  | 'place_lost'
  | 'switch';

export async function lockSession(call: PortCall<Trx>, id: string): Promise<SessionRow | undefined> {
  return call.trx
    .selectFrom('browser_sessions')
    .selectAll()
    .where('org_id', '=', call.orgId ?? '')
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
}

/** The hand-off of a session that ends goes with it. The event of the session tells both. */
async function cancelHandoff(call: PortCall<Trx>, sessionId: string): Promise<boolean> {
  const rows = await call.trx
    .selectFrom('handoffs')
    .select('id')
    .where('org_id', '=', call.orgId ?? '')
    .where('session_id', '=', sessionId)
    .where('state', 'in', ['open', 'taken'])
    .execute();
  for (const { id } of rows) {
    await follow(actOf(call), 'handoffs', id, { from: ['open', 'taken'], to: 'cancelled' });
  }
  return rows.length > 0;
}

/**
 * The next session of the account begins with a sign-in by a person, and a task asks for it. One that nobody
 * ever finished is removed: there is nothing in it.
 */
export async function loseSignIn(call: PortCall<Trx>, profileId: string | null, reason: string) {
  if (profileId === null) return;
  const profile = await call.trx
    .selectFrom('browser_profiles')
    .select(['state', 'signed_in_at'])
    .where('org_id', '=', call.orgId ?? '')
    .where('id', '=', profileId)
    .forUpdate()
    .executeTakeFirst();
  if (profile === undefined || profile.state === 'needs_sign_in') return;
  if (profile.signed_in_at === null) {
    await call.trx
      .deleteFrom('browser_profiles')
      .where('org_id', '=', call.orgId ?? '')
      .where('id', '=', profileId)
      .execute();
    return;
  }
  await follow(actOf(call), 'browser_profiles', profileId, {
    from: ['ready', 'signing_in'],
    to: 'needs_sign_in',
    set: { state_reason: reason },
  });
  await raiseSignIn(call, profileId, reason);
}

/** A sign-in that was under way when its session ended was not finished. */
async function leaveUnfinished(call: PortCall<Trx>, session: SessionRow, reason: string) {
  if (session.kind !== 'sign_in' || session.profile_id === null) return;
  const profile = await call.trx
    .selectFrom('browser_profiles')
    .select('state')
    .where('org_id', '=', call.orgId ?? '')
    .where('id', '=', session.profile_id)
    .executeTakeFirst();
  if (profile?.state === 'signing_in') await loseSignIn(call, session.profile_id, reason);
}

const keptUntil = (ended_at: Date): Date => new Date(ended_at.getTime() + recordingDays * 24 * 60 * 60_000);

/** The film is gone, and the action log stays for as long as the film would have. */
async function loseRecording(call: PortCall<Trx>, sessionId: string): Promise<void> {
  const ended_at = call.clock.now();
  await call.trx
    .updateTable('recordings')
    .set({ state: 'lost', ended_at, kept_until: keptUntil(ended_at) })
    .where('org_id', '=', call.orgId ?? '')
    .where('session_id', '=', sessionId)
    .where('state', '=', 'recording')
    .execute();
}

/**
 * "A session is never moved to the other place: its task is tried again" (21 section 14). It goes back to today's
 * queue, wherever it stood: with the person who was asked, in preparation, or being sent. Like one whose hand-off
 * lapsed it is tried 3 times at most, and then it waits for a person.
 */
async function tryTaskAgain(call: PortCall<Trx>, session: SessionRow, isNoProgress = false): Promise<void> {
  if (session.task_id === null) return;
  const task = await call.trx
    .selectFrom('tasks as task')
    .innerJoin('organizations as org', 'org.id', 'task.org_id')
    .select(['task.state', 'task.queue_group', 'task.handoff_tries', 'org.time_zone'])
    .where('task.org_id', '=', call.orgId ?? '')
    .where('task.id', '=', session.task_id)
    .executeTakeFirst();
  const most =
    isNoProgress || session.end_reason === 'no_progress' ? 1 : (timer('task_retry_after_handoff').tries ?? 3);
  // An approved item that did not leave stays approved, and the session of the next try carries it out.
  if (task === undefined) return;
  const isWorking = task.state === 'preparing' || task.state === 'sending';
  // A task that waits for a yes goes on waiting for it.
  if (!isWorking && !(task.state === 'needs_person' && task.queue_group === 'unblock')) return;
  const isLast = task.handoff_tries >= most;
  if (isWorking) {
    // Both changes are of this one moment, and the last one tells the event.
    await follow(actOf(call), 'tasks', session.task_id, {
      from: ['preparing', 'sending'],
      to: 'needs_person',
      set: { queue_group: 'unblock' },
      ...(isLast ? { event: 'task.needs_person' as const } : {}),
    });
  }
  if (isLast) return;
  await follow(actOf(call), 'tasks', session.task_id, {
    from: ['needs_person'],
    to: 'scheduled',
    set: {
      handoff_tries: task.handoff_tries + 1,
      due_date: localTime(call.clock.now(), task.time_zone).date,
    },
    event: 'task.retried',
  });
}

export interface Failure {
  readonly reason: FailReason;
  readonly detail: string;
  /** The sign-in may have changed on the site, and that was lost. */
  readonly cookies_changed: boolean;
}

/** It crashed, could not start, or lost its place. A session is never moved to the other place. */
export async function failSession(
  { call, machines }: Ending,
  sessionId: string,
  { reason, detail, cookies_changed }: Failure,
): Promise<'failed' | 'ended' | 'over'> {
  const session = await lockSession(call, sessionId);
  if (session === undefined) return 'over';
  const isStale = session.profile_id !== null && (cookies_changed || reason === 'signed_out');
  const orgId = call.orgId ?? '';
  let outcome: 'failed' | 'ended' | 'over' = 'over';
  if (session.state === 'closing') {
    await endSession({ call, machines }, sessionId);
    outcome = 'ended';
  } else if (['starting', 'running', 'handoff'].includes(session.state)) {
    await cancelHandoff(call, sessionId);
    await machines.transition(call, {
      table: 'browser_sessions',
      id: sessionId,
      to: 'failed',
      event: 'session.failed',
      set: { end_reason: reason, end_detail: detail.slice(0, 1000), needs_fresh_sign_in: isStale },
      params: { reason },
    });
    await tryTaskAgain(call, session, detail === 'no_progress' || session.end_reason === 'no_progress');
    outcome = 'failed';
  } else if (isStale && session.state === 'failed') {
    // The place was lost first, and the machine says only now what became of the sign-in.
    await call.trx
      .updateTable('browser_sessions')
      .set({ needs_fresh_sign_in: true })
      .where('org_id', '=', orgId)
      .where('id', '=', sessionId)
      .execute();
  }
  if (outcome === 'failed') await noteCosts(call, sessionId);
  await loseRecording(call, sessionId);
  if (isStale) {
    const why = reason === 'signed_out' ? 'The site had signed the account out' : 'The browser crashed';
    await loseSignIn(call, session.profile_id, why);
  } else await leaveUnfinished(call, session, 'The sign-in was not finished');
  return outcome;
}

/** The profile is written back and the lock is released. */
export async function endSession({ call, machines }: Ending, sessionId: string): Promise<boolean> {
  const session = await lockSession(call, sessionId);
  if (session?.state !== 'closing') return false;
  const to = session.ends_as === 'finished' ? 'finished' : 'stopped';
  await cancelHandoff(call, sessionId);
  await machines.transition(call, {
    table: 'browser_sessions',
    id: sessionId,
    to,
    event: to === 'finished' ? 'session.finished' : 'session.stopped',
  });
  await noteCosts(call, sessionId);
  await loseRecording(call, sessionId);
  await leaveUnfinished(call, session, 'The sign-in was not finished');
  if (session.profile_id !== null && session.running_at !== null) {
    const now = call.clock.now();
    // One that a site stopped with a question kept nothing alive.
    const wasVisit = session.kind === 'keep_alive' && to === 'finished';
    await call.trx
      .updateTable('browser_profiles')
      .set({ last_used_at: now, ...(wasVisit ? { kept_alive_at: now } : {}) })
      .where('org_id', '=', call.orgId ?? '')
      .where('id', '=', session.profile_id)
      .where('state', '=', 'ready')
      .execute();
  }
  return true;
}

export interface Film {
  readonly recording_id: string;
  readonly file_key: string;
  readonly size_bytes: number;
  readonly duration_ms: number;
  readonly ended_at: Date;
}

/** The film is there: in the file store, or on the runner. */
export async function storeRecording(call: PortCall<Trx>, sessionId: string, film: Film): Promise<void> {
  await call.trx
    .updateTable('recordings')
    .set({
      state: 'stored',
      file_key: film.file_key,
      size_bytes: film.size_bytes,
      duration_ms: film.duration_ms,
      ended_at: film.ended_at,
      kept_until: keptUntil(film.ended_at),
    })
    .where('org_id', '=', call.orgId ?? '')
    .where('id', '=', film.recording_id)
    .where('session_id', '=', sessionId)
    .where('state', 'in', ['recording', 'lost'])
    .execute();
}

export type CloseReason = 'goal_met' | 'no_progress' | 'deadline' | 'budget' | 'switch';

/** Begins to close a session that runs, or, for a switch, one that is held or has not come up yet. */
export async function beginClosing(
  ending: Ending,
  sessionId: string,
  reason: CloseReason,
  detail: string | null = null,
): Promise<boolean> {
  const { call, machines } = ending;
  const session = await lockSession(call, sessionId);
  if (session === undefined) return false;
  const set = {
    ends_as: reason === 'goal_met' ? 'finished' : 'stopped',
    end_reason: reason,
    end_detail: detail,
  };
  if (session.state === 'running') {
    await machines.transition(call, {
      table: 'browser_sessions',
      id: sessionId,
      from: ['running'],
      to: 'closing',
      event: 'session.closing',
      set,
      params: { reason },
    });
    return true;
  }
  if (session.state === 'handoff' && reason === 'switch') {
    const wasHeld = await cancelHandoff(call, sessionId);
    await follow(actOf(call), 'browser_sessions', sessionId, {
      from: ['handoff'],
      to: 'closing',
      set,
      event: 'session.closing',
      params: { reason },
    });
    if (wasHeld) await tryTaskAgain(call, session);
    return true;
  }
  if (session.state === 'starting') {
    if (reason === 'no_progress') {
      await call.trx
        .updateTable('browser_sessions')
        .set({ end_reason: 'no_progress' })
        .where('org_id', '=', call.orgId ?? '')
        .where('id', '=', sessionId)
        .execute();
    }
    // From there it can only fail, and it has done nothing yet.
    await failSession(ending, sessionId, {
      reason: reason === 'switch' ? 'switch' : 'browser_not_started',
      detail:
        reason === 'switch'
          ? 'Browser work was stopped by the platform'
          : (detail ?? 'It ended before its page was there'),
      cookies_changed: false,
    });
    return true;
  }
  return false;
}

/**
 * The site showed a check to a visit that keeps a sign-in alive. That says nothing about the sign-in, which stays
 * ready, and nobody is asked at night for a visit: it counts as a challenge of this place, and is made again later.
 */
export async function endChallenged(
  ending: Ending,
  session: SessionRow,
  detail: string | null,
): Promise<void> {
  const { trx, orgId, clock } = ending.call;
  const words = detail ?? 'The site showed a check, so the visit ended';
  if (!(await beginClosing(ending, session.id, 'no_progress', words))) return;
  await trx
    .updateTable('browser_sessions')
    .set((eb) => ({ challenge_count: eb('challenge_count', '+', 1) }))
    .where('org_id', '=', orgId ?? '')
    .where('id', '=', session.id)
    .execute();
  if (session.kind !== 'keep_alive' || session.profile_id === null) return;
  const profile = await trx
    .selectFrom('browser_profiles')
    .select('sign_in_ends_at')
    .where('org_id', '=', orgId ?? '')
    .where('id', '=', session.profile_id)
    .executeTakeFirst();
  await trx
    .updateTable('browser_profiles')
    .set({ keep_alive_due_at: nextTry(clock.now(), profile?.sign_in_ends_at ?? null) })
    .where('org_id', '=', orgId ?? '')
    .where('id', '=', session.profile_id)
    .where('state', '=', 'ready')
    .execute();
}
