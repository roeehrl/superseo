/**
 * Why the platform holds a task, as `tasks.held_reason` keeps it and the calendar shows it. Whoever ends a cause
 * finds its tasks by these words. A gate has words of its own (`gates.ts`), and so has a hold by hand.
 */
/** The narrower of two that stand is the one that is shown. */
export const itemDisputed = 'the plan item is disputed';
export const campaignPaused = 'the campaign is paused';
export const productPaused = 'The product is paused';
export const launchNotMade = 'the launch post was not made';
/** 13 section 5.12: "the launch task waits for that run". */
export const launchUnread = 'the rules of its place are read again before the launch';
export const vetoedReason = 'It rests on knowledge that was vetoed.';
export const heldOverPace = 'Its account went over the pace of this place with a post by hand.';

export const accountWaits = {
  paused: 'Its account is paused.',
  warned: 'Something happened to its account. A person decides whether it goes on.',
  removal: 'A post of its account was removed. A person decides whether the account goes on.',
  over_pace: heldOverPace,
} as const;

export const connectionWaits = {
  paused: 'The connection of its account is paused.',
  lost: 'The connection of its account was lost.',
  removed: 'The connection of its account was removed.',
  switched_off: 'SuperSEO has switched the provider of its account off.',
} as const;
export type ConnectionWait = keyof typeof connectionWaits;
