/**
 * What the handlers of `outreach` and `suppression`, the page behind an opt-out link and the jobs of the mailbox
 * share. A change takes an `Act`: `deskOf(ctx)` in a handler, `actOf(call)` in a job or a port.
 */
export { changeSequence, makeSequence } from './change.ts';
export { enrollPeople, givenPeople, removePerson } from './enroll.ts';
export * from './lift.ts';
export * from './list.ts';
export * from './mailbox.ts';
export { writeMessages } from './messages.ts';
export { askNote, noteActsOn, sendNote } from './note.ts';
export * from './opt-out-host.ts';
export * from './people.ts';
export * from './plan.ts';
export * from './reach.ts';
export * from './release.ts';
export * from './sequence.ts';
export * from './shapes.ts';
export { standingKindFor } from './standing.ts';
export * from './text.ts';
export { keepText, keepTextsOfFewer, textToRelease } from './text-draft.ts';
