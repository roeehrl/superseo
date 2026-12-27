# A bad release

## When this applies

Something that worked before a deploy does not work after it: the smoke test said `NO`, alerts began with the release, or people report it.

## What the platform does by itself

When a program does not come up, the deploy puts the release before it back and says so. When only the smoke test fails, the new release stays, and you are asked
whether to go back.

## What you do

**Mac.**

1. **Does something leave that should not?** First `infra/deploy.sh --switch OUTBOUND off`.
2. What runs, and what can be gone back to:

   ```
   infra/deploy.sh --status
   infra/deploy.sh --follow
   ```

3. Go back. It takes the images of the release before, and leaves the database as it is, which that release can work with:

   ```
   infra/deploy.sh --rollback
   ```

   To an earlier one: `infra/deploy.sh --rollback <commit>`. Not past a migration that dropped something: the log of that deploy says "A backup first".
4. **Half done**, because the line broke or a step failed: the same `infra/deploy.sh <commit>` again goes on where it stopped, and `--rollback` goes back to what
   was whole.
5. **The data is wrong too.** Going back does not mend it. Stop sending, and think before you restore: `infra/backup/restore.sh` gives up everything after the
   backup. Mostly a correction by a new migration is better.
6. The fault becomes a test, and then it is mended and deployed as every other change.

## It is over when

`infra/deploy.sh --status` names the release you wanted with every service "healthy", the smoke test has no `NO`, and sending is on again if you
turned it off:

```
ssh superseo 'bash /opt/superseo/infra/test/smoke.sh'
infra/deploy.sh --switch OUTBOUND on
```
