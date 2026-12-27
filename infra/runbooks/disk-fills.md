# The disk fills

## When this applies

The alert at 70%, and the page at 85%. It names the disk: `server` is the server's own, `database` is the volume at `/mnt/superseo`.

## What the platform does by itself

Logs have a limit. Old partitions, recordings and files are deleted after their time by the job `retention.purge`. Old images go with each deploy.

## What you do

**Server.**

1. Which one, and by what:

   ```
   df -h / /mnt/superseo
   du -xh --max-depth=1 /mnt/superseo
   docker system df
   journalctl --disk-usage
   ```

2. **The volume.** The largest tables. Most are partitions of one month, with the month in their name:

   ```
   docker compose exec -T postgres psql --username=postgres --dbname=superseo --command "select c.relname as table, pg_size_pretty(pg_total_relation_size(c.oid)) as size from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname not in ('pg_catalog', 'information_schema') order by pg_total_relation_size(c.oid) desc limit 20"
   ```

3. Does the job that deletes run? Its last run has to be from last night:

   ```
   docker compose run --rm ops read job.schedule_list
   docker compose run --rm ops read job.list --state failed --kind retention.purge
   ```

   **Never delete a file under `pgdata` by hand, and drop no table.**
4. **Make the volume larger**, which needs no stop. In the console of Hetzner: the volume, "Resize". It cannot be made smaller again. Then:

   ```
   resize2fs "$(findmnt --noheadings --output SOURCE /mnt/superseo)"
   df -h /mnt/superseo
   ```

5. **The server's own disk.** What Docker does not use any more, and the journal:

   ```
   docker image prune --all --force
   docker builder prune --all --force
   journalctl --vacuum-size=500M
   ```

   An image that is needed for a rollback is fetched again.
6. **It is full already**, and the database has stopped: step 4 first, then `docker compose up --detach --wait postgres` and the rest with the last
   `infra/deploy.sh <commit>` from the Mac.

## It is over when

`df` says under 70% for both, and the alert "ended". When the volume grew by more than a tenth in a month, look at the chart of the disk and enlarge it before the
next alert.
