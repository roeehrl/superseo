/**
 * "Runs alone until". Chapter 28 section 6, chapter 21 section 28.
 *
 *   computeRunway(call, hard)          the job `runway.compute`
 *   readRunway(trx, orgId, options)    `queue.runway_get`
 *   runsAloneIfAnswered(trx, at, id)  what it would answer once a proposed standing approval is given or declined
 *   runwayDays(trx, orgId, now)        the values of `ops.runway_days` for the snapshot of a day
 *   createRunwayConsumer(jobs)         queues the job after an event that can move a date
 *   runwayJob(orgId)                   the same job, for an operation that raises no such event
 */
export { createRunwayConsumer, runwayJob, runwayMovers } from './consumer.ts';
export { daysUntil, endOf, firstStopOf, type Horizon, horizonOf } from './dates.ts';
export { type RunsAloneIf, runsAloneIfAnswered } from './if-answered.ts';
export { type ProductRunway, type Runway, type RunwayDays, readRunway, runwayDays } from './read.ts';
export { readRows } from './rows.ts';
export { computeRunway } from './store.ts';
export { streamsOf } from './streams.ts';
export type { Move, Rows, StoppedWhy, StoredFirstStop, StoredStream, Stream } from './types.ts';
