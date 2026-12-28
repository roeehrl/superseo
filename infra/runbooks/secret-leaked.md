# A secret leaked

## When this applies

A key was in a chat, a screenshot, a repository, a log or on a machine that is gone. Or you only think so: **the least doubt is enough**.

## What the platform does by itself

Nothing. No program can know it. Every use of an operation is in the audit log, by whom and through what, and no log of ours should hold a secret.

## What you do

**1. Change it at once, at the provider first.** Then here. `put` and `change` start again what uses it. **Mac:**

| What leaked | At its provider | Here |
|---|---|---|
| A model provider's key | A new key. Delete the old one | Server: `docker compose run --rm ops call provider.key_set --provider <anthropic or gemini>` |
| An application's secret: Google, GitHub, LinkedIn, Threads, a search or data key | A new secret, or a new private key. Delete the old one | Connectors in the admin app |
| NimerPay's key, or the secret of its events | In its console a new key, and the old one revoked (`api_keys.create`, `api_keys.revoke`). For the secret: `webhooks.endpoints.roll_secret` with no overlap | Connectors in the admin app, key and secret together. The key of the build: the secret `NIMERPAY_SANDBOX_KEY` or `NIMERPAY_LIVE_KEY` of its environment at GitHub |
| The key of the build for NimerPay's repository | At GitHub, under Deploy keys of `roeehrl/nimerpay`: delete it. It could read that code, so look at what the code itself would give away | A new one: part 5 of [FIRST-SETUP.md](../FIRST-SETUP.md) |
| A package at `ghcr.io` (`app`, `broker`, `web`, `unchecked/*` or `runner`) became public | At GitHub, under Packages: its settings, Delete this package at once. GitHub cannot make a public package private again | If any image or cached layer was pushed to it, treat NimerPay's SDK code as published (`app` and `unchecked/*:cache` hold it). Create it anew as private with `REGISTRY=<registry> bash scripts/ci/images.sh private`: part 5 of [FIRST-SETUP.md](../FIRST-SETUP.md) |
| The mail key, the report secret, the pager SMTP key, the sign-in secret, the push token, the R2 key | A new one. Delete the old one | `infra/secrets/secrets.sh put <mail_key, mail_report_secret, pager_mail_key, signin_google_secret, push_token or r2_key>` |
| An address of a heartbeat, or Pushover's | A new check, or a new application | `infra/secrets/secrets.sh put <heartbeat_url, backup_heartbeat_url, pushover_user or pushover_token>` |
| A connection of an organization | The person takes the access back there | "Disconnect" and "Reconnect" on Connections |
| A site password or an authenticator secret | The person changes it at the site | Entered again on Accounts |
| An API token or an agent login | | It is ended on Agent logins |
| The session secret | | `infra/secrets/secrets.sh change session_secret`. Everybody signs in again |
| The key that signs passes | | `infra/secrets/secrets.sh change pass_signing_key`, and after an hour `infra/secrets/secrets.sh finish pass_signing_key` |
| The master key | | `infra/secrets/secrets.sh change master_key`, then `infra/secrets/secrets.sh finish master_key`. Keep the rotated-out key offline for 35 days: restoring a backup from before the rotation needs it (`restore.sh` prompts for it or reads `SUPERSEO_OLD_MASTER_KEY`). Who had it **and** a copy of the database has every connection too: then change those as well |
| A password of the database or of Redis | | `infra/secrets/secrets.sh change <postgres_password, database_url_api, database_url_admin, database_url_worker, database_url_backup or redis_url>` |
| The secret of the web search | | `infra/secrets/secrets.sh change searxng_secret`. Only the search starts again |
| A key of the cloud broker | | `infra/secrets/secrets.sh change broker_identity_key --yes`, and `broker_sealing_key` the same way. Site passwords for the cloud are then typed in again |
| The private key of the backups | A new R2 key: who has the old one still has to be kept from the files | A new one with `age-keygen -pq=false -o backup.key` (on `age` 1.4+, `-pq=false` keeps the classic `age1...` X25519 recipient accepted by the server), its public half as `BACKUP_PUBLIC_KEY` in `/opt/superseo/infra/.env`, and a backup now. Keep the old one for the backups that are there |
| The key of the runner's releases | | Step 2 below |
| The file of `secrets.sh save` with its passphrase, or the server itself | All of the above | Part 8 of [rebuild.md](../rebuild.md), "If someone was in the old server" |

Then save the new state into the password manager:

```
infra/secrets/secrets.sh list
infra/secrets/secrets.sh save
```

**2. The key of the runner's releases** lets its holder sign a program for the Mac mini, though not offer it: that needs you, signed in. Stop the
runner there with `limactl shell superseo sudo superseo-runner stop`. Make a new key, `infra/runner/sign.sh new-key <id>`, build and sign a release with it as
in part 14 of [FIRST-SETUP.md](../FIRST-SETUP.md), and remove and install the runner anew, so that it never takes a release of the old key.

**3. A session or a token was among it: end the agent logins.** At once and for everybody, **Mac**: `infra/deploy.sh --switch MCP off`. Then end each on Agent logins, and turn it on
again.

**4. What was done with it?** The admin app's own log, and for an organization its AccessLog. **Server:**

```
docker compose run --rm ops read audit.list --from <2027-01-31T00:00:00Z> --limit 100
```

At the provider look at its own log of the key. Write down what could have been done, and from when to when. When data of other people was within reach,
somebody has to be told, and there are time limits for it: ask your lawyer on the same day.

**5. How did it get out?** Search where it may stand, without writing it into a command. **Server.** The first line asks for the secret and does not show it. The count
should be 0:

```
read -rs leaked
journalctl --since -30d -o cat | grep -cF -f <(printf '%s' "$leaked")
unset leaked
```

If it is not 0, a log of ours holds secrets: that is a fault, and becomes a test like the one with the planted secrets (chapter 26 section 13).

## It is over when

The old secret is refused at its provider, which you tried or saw there. What uses the new one works. You know what was done with the old one, and how it got out.
