# The platform's own mail is down

## When this applies

- The alert that the mail service refuses, does not answer or has sent no report for 30 minutes.
- Sign-in links do not arrive, and digests are late.

It is about sign-in links and notices. An outreach mailbox is another thing: [A mailbox pauses itself](mailbox-paused.md).

## What the platform does by itself

- Messages wait and are tried again for 24 hours. One about a request that has expired meanwhile is dropped.
- Push and the notices in the app go on, so a `stop` still reaches a phone. Signing in with Google still works.

## What you do

1. Read the status page of Resend, and its own list of emails: is ours in it?
2. **Not in the list.** The key was refused or a limit is reached. **Server:**

   ```
   docker compose run --rm ops read job.list --state retrying --queue notify
   journalctl CONTAINER_NAME=superseo-worker-1 -o cat --since -1h | grep -i mail | tail -n 20
   ```

   A new key with "Sending access" goes in from the **Mac**. The programs that use it start again by themselves:

   ```
   infra/secrets/secrets.sh put mail_key
   infra/secrets/secrets.sh save
   ```

3. **In the list, and refused or bounced.** Look at the domain at Resend: it has to say "Verified". **Mac**, the records that it asks for, by the
   names on its page:

   ```
   dig +short TXT resend._domainkey.<base-domain>
   ```

   A record that is gone was lost at the DNS host: put it back.
4. **Delivered, and no reports here.** The webhook at Resend: `<API_ORIGIN>/hooks/resend` (`https://api.<base-domain>/hooks/resend` by default), turned on, with its last answers. When its
   secret was made anew: `infra/secrets/secrets.sh put mail_report_secret`.
5. **One person alone.** Their address bounced, and the platform stopped writing to it. They correct it on their profile.
6. **The service is gone for more than a day.** Another one is an adapter behind the same interface (`services/api/src/auth/mail`), its key, its records and `MAIL_FROM`.
   Until then people sign in with Google.

The email of the alerts goes through the same service. While it is down only Pushover and the outside checker reach you.

## It is over when

A sign-in link arrives, no job of the notices is waiting, and reports come in again: on Notifications a new email says "delivered".
