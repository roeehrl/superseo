# Decisions were taken by default that should not have been

## When this applies

The weekly review shows under "Decided without you" something that you would have decided otherwise, or a person says so.

## What the platform does by itself

Only what can be undone is decided by default, after the wait of the organization, and with a notice before. A yes for something that leaves, a mailbox and a trip are **never** decided so.

## What you do

1. See all of it: what was taken, and what will be. WeeklyReview, or `decision.list` with the state `decided_by_default` and then `waiting`.
2. Undo it there (`decision.undo`). When it cannot be undone any more, the row says why: then correct the record itself, such as the plan item or the campaign.
3. Look at what came of it: tasks and drafts of a campaign that you did not want are stopped on the campaign's page.
4. Decide now what is still waiting.
5. **It was too quick.** An admin lengthens the wait in Settings (`settings.default_wait_set`), up to 168 hours, which is a week. It counts for what is proposed from then on.
6. **The notice did not reach you**: [A `stop` notice was not delivered](stop-not-delivered.md), by the same steps.
7. **What it chose was a bad choice.** Say so with the reason, where the choice was made. The agents read it.

## It is over when

Nothing is in "Decided without you" that you do not agree with, and the wait is one that you can keep.
