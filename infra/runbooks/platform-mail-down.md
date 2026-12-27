# The platform's own mail is down

## When this applies

- The alert that the mail service refuses, does not answer or has sent no report for 30 minutes.
- Sign-in links do not arrive, and digests are late.

It is about sign-in links and notices. An outreach mailbox is another thing: [A mailbox pauses itself](mailbox-paused.md).

## What the platform does by itself

- Messages wait and are tried again for 24 hours. One about a request that has expired meanwhile is dropped.
- Push and the notices in the app go on, so a `stop` still reaches a phone. Signing in with Google still works.

## What you do

1. Read the status page of Brevo, and its transactional email logs: is ours in it?
2. **Not in the logs.** The key was refused, the server's IP is not authorized, or a limit is reached. **Server:**

   ```
   docker compose run --rm ops read job.list --state retrying --queue notify
   journalctl CONTAINER_NAME=superseo-worker-1 -o cat --since -1h | grep -i mail | tail -n 20
   ```

   If the response is `401 unauthorized`, check **Brevo → Security → Authorized IPs** and add the server's public IPv4 address.
   A new API key (`xkeysib-...`) goes in from the **Mac** (for Grafana alert SMTP, rotate `pager_mail_key` with an `xsmtpsib-...` SMTP key). The programs that use it start again by themselves:

   ```
   infra/secrets/secrets.sh put mail_key
   infra/secrets/secrets.sh save
   ```

3. **In the logs, and refused or bounced.** Look at the domain in **Brevo → Senders, Domains & Dedicated IPs → Domains**: it has to be authenticated. **Mac**, check the DNS records that Brevo asks for:

   ```
   dig +short TXT brevo1._domainkey.<base-domain>
   dig +short TXT brevo2._domainkey.<base-domain>
   ```

   A record that is gone was lost at the DNS host: put it back.
4. **Delivered, and no reports here.** Check the transactional webhook at Brevo: `<API_ORIGIN>/hooks/brevo` (`https://api.<base-domain>/hooks/brevo` by default), turned on with Bearer authentication, with its last deliveries. When its
   Bearer token was changed: `infra/secrets/secrets.sh put mail_report_secret`.
5. **One person alone.** Their address bounced, and the platform stopped writing to it. They correct it on their profile.
6. **The service is gone for more than a day.** Another one is an adapter behind the same interface (`services/api/src/auth/mail`), its key, its records and `MAIL_FROM`.
   Until then people sign in with Google.

The email of the alerts goes through Brevo SMTP (`pager_mail_key` and `PAGER_MAIL_USER`). While it is down only Pushover and the outside checker reach you.

## It is over when

A sign-in link arrives, no job of the notices is waiting, and reports come in again: on Notifications a new email says "delivered".
