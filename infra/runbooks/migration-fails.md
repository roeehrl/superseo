# A migration fails

## When this applies

A deploy ends with "A migration failed. The release before is still serving, and nothing else was changed."

## What the platform does by itself

The deploy stops before a new program starts. Each migration is one transaction: it is there whole, or not at all. Before one that drops or rewrites data a backup was made.

## What you do

1. Read which one, and why. **Mac**, then **Server** for what still waits:

   ```
   infra/deploy.sh --follow
   ```

   ```
   docker compose run --rm --no-deps migrate migrations
   ```

2. | It says | Do |
   |---|---|
   | `lock timeout` | A long query held the table. Wait some minutes, and run the same deploy again |
   | A row breaks a constraint | The data is other than was thought. Look at those rows, and mend it in the migration of the next release |
   | Anything else | A fault in the file |

3. **Mend it in a new file, and never in one that was applied anywhere.** A file that failed here and was applied nowhere is replaced by a corrected one of the next commit. Try it on a
   scratch database first (`CLAUDE.md`, "Database"), and deploy that commit.
4. **A destructive one ran in part.** That happens only with a migration that does not run in one transaction. The way back is the backup from a moment before, whose name begins with its time
   and has `before-` and the migration in it:

   ```
   infra/restore-drill.sh --list
   infra/backup/restore.sh --backup <name>
   ```

   Then everything of [rebuild.md](../rebuild.md) part 7, from "The reconciling job" on.

## It is over when

The deploy went through, and no migration waits: `{"pending":[]}`. If you restored, sending was turned on again as part 7 says.
