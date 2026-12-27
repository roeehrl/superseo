# The server is lost: a new one, line by line

Chapter 25 section 8. The target is 2 hours. Do it once on purpose, before phase 2, and note beside each part how long
it took: the times here are what is planned.

A line in a grey box is typed as it stands. What is in `<angle brackets>` you fill in. **Mac** means your own machine,
in the folder of this repository. **Server** means a line typed on the new server.

If this is the very first server and there is nothing to restore, read "The very first time" at the end beside each
part.

## 0. Before you start (5 minutes)

You need these at hand. All of them are in the password manager, or behind an account that is.

| What | Where it is |
|---|---|
| The file `superseo-secrets-<date>.tar.age`, with its passphrase | Password manager. The second copy is offline |
| The private key of the backup, `backup.key` | Password manager, and `~/.config/superseo/backup.key` on the Mac |
| The accounts at Hetzner, Cloudflare (R2), the DNS host of `codonic.dev`, Tailscale (the private network) and the registry of the images | Password manager |

**Mac.** The programs, the newest state of the repository, and the key of the backup in its place:

```
brew install age git openssl rsync jq
git fetch origin && git checkout main && git pull
mkdir -p ~/.config/superseo && chmod 700 ~/.config/superseo
ls -l ~/.config/superseo/backup.key
```

If the last line finds nothing, copy the file there from the password manager, then `chmod 600` it.

**Is the old server really gone?** If it can still be reached, stop what sends, so that two servers never do:

```
ssh superseo 'cd /opt/superseo/infra && docker compose stop worker broker api admin-api'
```

If it was taken over by someone and not only lost, keep its disk for later, change every key that was on it (part 8), and
use a backup from before that day.

## 1. The server and its volume (15 minutes)

In the console of Hetzner:

1. **Volume.** Look whether the old volume of 40 GB is still there. If it is, and nobody broke into the old server, detach
   it from the old one. It has the database as it was a moment before the loss, which is better than any backup. If it is not
   there, make a new volume of 40 GB in the location where the server will be.
2. **Firewall.** Make one named `superseo`, or take the old one. Inbound, and nothing else: TCP 80 and TCP 443 from
   anywhere, UDP 41641 from anywhere (the private network), and for the next half hour TCP 22 from your own address.
   Docker opens its ports past a firewall on the server itself, so the one of Hetzner is what counts.
3. **Server.** 4 cores and 8 GB, Debian 13, the same processor kind that the images are built for (x86 unless you chose
   Arm). Give it your SSH key, the firewall and the volume. No password.

Write down its public address: `<public address>`.

**Mac.**

```
ssh root@<public address>
```

**Server.** All system updates, then the volume. The first line shows its name, such as `/dev/sdb`:

```
apt-get update && apt-get --yes full-upgrade
lsblk -o NAME,SIZE,FSTYPE,LABEL,MOUNTPOINT
```

Only for a **new, empty** volume. This deletes everything on it, so look twice at the name:

```
mkfs.ext4 -L superseo <the volume, such as /dev/sdb>
```

For an old volume, whose label may be missing: `e2label <the volume> superseo`. Then for both:

```
umount <the volume> 2>/dev/null
mkdir -p /mnt/superseo
echo 'LABEL=superseo /mnt/superseo ext4 defaults,discard,nofail 0 2' >> /etc/fstab
systemctl daemon-reload && mount /mnt/superseo && findmnt /mnt/superseo
mkdir -p /mnt/superseo/pgdata /mnt/superseo/profiles /mnt/superseo/watched
chown 999:999 /mnt/superseo/pgdata && chown 10001:10001 /mnt/superseo/profiles
chmod 700 /mnt/superseo /mnt/superseo/pgdata /mnt/superseo/profiles
chmod 755 /mnt/superseo/watched
```

If Hetzner put a line of its own for the volume into `/etc/fstab`, delete that line.

## 2. The private network and SSH (10 minutes)

**Server.** The last line prints an address. Open it on the Mac and sign in. In the Tailscale console, turn "key expiry" off
for this machine, and remove the old one:

```
curl -fsSL https://pkgs.tailscale.com/stable/debian/trixie.noarmor.gpg -o /usr/share/keyrings/tailscale-archive-keyring.gpg
curl -fsSL https://pkgs.tailscale.com/stable/debian/trixie.tailscale-keyring.list -o /etc/apt/sources.list.d/tailscale.list
apt-get update && apt-get install --yes tailscale
tailscale up --hostname superseo
```

Its address in the private network, `<private address>`, which begins with 100:

```
tailscale ip -4
```

At a start of the server, Docker may come up before that address is there. This lets it open its ports all the same:

```
echo 'net.ipv4.ip_nonlocal_bind = 1' > /etc/sysctl.d/60-superseo.conf && sysctl --system | grep nonlocal
```

SSH with keys only:

```
printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\n' > /etc/ssh/sshd_config.d/60-superseo.conf
sshd -t && systemctl reload ssh
```

**Mac.** The name that every script of `infra/` uses. Put this into `~/.ssh/config`, in the place of an older one:

```
Host superseo
  HostName <private address>
  User root
  ServerAliveInterval 30
```

```
ssh-keygen -R <private address>
ssh superseo hostname
```

When that answers, take TCP 22 out of the firewall at Hetzner. From now on SSH goes through the private network alone.

## 3. Docker (5 minutes)

**Server** (`ssh superseo`):

```
apt-get install --yes ca-certificates curl rsync jq python3 openssl
curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian trixie stable" > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install --yes docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
docker run --rm hello-world | grep Hello && docker image rm hello-world
timedatectl show --property=NTPSynchronized
```

The last line has to say `yes`: sign-in codes and the times of everything hang on the clock.

Install the persistent container firewall rules (`DOCKER-USER` and `INPUT`) so containers cannot reach cloud metadata,
private networks, Tailscale, or new connections on the host itself (same script as part 4 of
[FIRST-SETUP.md](FIRST-SETUP.md)):

```
apt-get install --yes iptables
cat >/usr/local/sbin/superseo-firewall.sh <<'EOF'
#!/bin/sh
set -eu
for iface in br-+ docker0; do
  for cidr in 169.254.0.0/16 10.0.0.0/8 192.168.0.0/16 100.64.0.0/10; do
    iptables -C DOCKER-USER -i "$iface" -d "$cidr" -j DROP 2>/dev/null ||
      iptables -I DOCKER-USER 1 -i "$iface" -d "$cidr" -j DROP
  done
  iptables -C DOCKER-USER -i "$iface" ! -o br-+ -d 172.16.0.0/12 -j DROP 2>/dev/null ||
    iptables -I DOCKER-USER 1 -i "$iface" ! -o br-+ -d 172.16.0.0/12 -j DROP
  iptables -C INPUT -i "$iface" -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT 2>/dev/null ||
    iptables -I INPUT 1 -i "$iface" -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
  iptables -C INPUT -i "$iface" -m conntrack --ctstate NEW -j DROP 2>/dev/null ||
    iptables -I INPUT 2 -i "$iface" -m conntrack --ctstate NEW -j DROP
done
EOF
chmod 755 /usr/local/sbin/superseo-firewall.sh
cat >/etc/systemd/system/superseo-firewall.service <<'EOF'
[Unit]
Description=SuperSEO container egress and host-access firewall rules
Requires=docker.service
After=docker.service
PartOf=docker.service

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/superseo-firewall.sh
RemainAfterExit=yes

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload && systemctl enable --now superseo-firewall.service
iptables -S DOCKER-USER && iptables -S INPUT | grep -E 'br-\+|docker0'
```

Then sign in to the registry.
It asks for the name and for an access token that may only read packages, and shows neither:

```
docker login <the registry, such as ghcr.io>
```

**Mac.** Do the same `docker login` here if you have not before.

## 4. The files, the settings and the secrets (10 minutes)

**Mac.** `<commit>` is the release that ran last. It is the newest entry of your registry, or that of `git log origin/main`
which you deployed last. The first line puts the files there, the second the secrets and the settings:

```
infra/deploy.sh --prepare <commit>
infra/secrets/secrets.sh load superseo-secrets-<date>.tar.age
infra/secrets/secrets.sh list
```

**Server.** The addresses are new. Sending is off from the start:

```
nano /opt/superseo/infra/.env
```

Set these four lines, and leave the others as they are:

```
PUBLIC_ADDRESS=<public address>
PRIVATE_ADDRESS=<private address>
VOLUME_DIR=/mnt/superseo
OUTBOUND=off
```

**Mac.** Once more, which now names the images in the settings, and then what the watching needs on the server:

```
infra/deploy.sh --prepare <commit>
ssh superseo bash /opt/superseo/infra/metrics/host/install.sh
```

## 5. The database (20 minutes)

**The old volume is there** (part 1): it has the database already. Go on with part 6, and leave out "The reconciling job"
in part 7: nothing was lost, so nothing can go out twice. If the database does not come up in part 6, stop everything
(`ssh superseo 'cd /opt/superseo/infra && docker compose down'`), empty `/mnt/superseo/pgdata`, and come back here.

**It is not.** **Mac.** The backups that are there, and then the restore of the newest. It asks once, fetches the backup,
decrypts it on the Mac, puts it into the new database, starts the platform with sending off, and runs the reconciling job.
That job pauses every standing approval, and marks what went out after the backup was made:

```
infra/restore-drill.sh --list
infra/backup/restore.sh
```

Write down the time of the backup that it names. Everything after it is gone.

If the backup was made **before** a `master_key` rotation, `restore.sh` checks decryption before starting services and pauses
if the active key cannot open every secret. Provide the rotated-out master key (kept offline for 35 days after
`secrets.sh finish master_key`) when prompted, or pass `SUPERSEO_OLD_MASTER_KEY=<file>`. After the restore finishes, run
`infra/secrets/secrets.sh finish master_key` to rewrap the restored database onto the current key, and then
`infra/secrets/secrets.sh save`.

If it breaks off, run it again: it begins from the start. The live database is kept aside under a timestamped name
(`superseo_before_restore_*`) until you remove it after sending is back on with `infra/backup/restore.sh --drop-old`.
If the disk does not have room for two copies of the database, take a last backup first. If only the reconciling job failed, that is the last line of
what it does: `ssh superseo 'cd /opt/superseo/infra && docker compose run --rm --no-deps migrate backup reconcile'`, and
then `ssh superseo "sed -i 's/^reconciled no/reconciled yes/' /opt/superseo/restored"`.

## 6. The names, and the release (20 minutes)

**At the DNS host** of `codonic.dev`. Leave the records of the mail service as they are:

| Name | Type | Value |
|---|---|---|
| `superseo.codonic.dev` | A | `<public address>` |
| `api.superseo.codonic.dev` | A | `<public address>` |
| `runner.superseo.codonic.dev` | A | `<public address>` |
| `admin.superseo.codonic.dev` | A | `<private address>` |
| `admin-api.superseo.codonic.dev` | A | `<private address>` |

No AAAA record: the server answers on this one address. **Mac.** Wait until the new address is seen. A few minutes, or as
long as the old record said it may be kept:

```
dig +short superseo.codonic.dev api.superseo.codonic.dev runner.superseo.codonic.dev admin.superseo.codonic.dev
```

Then the ordinary deploy of the same commit. It finds the database as it is, sets up the nightly backup, gets the
certificates, writes the release record and runs the smoke test:

```
infra/deploy.sh <commit> --notes 'A new server'
```

When the smoke test fails at the app or at MCP alone, the certificates are not there yet: wait two minutes, and run the
same line again. When the admin names have their certificates from the server's own authority (`ADMIN_CERTIFICATES=internal`),
that authority is new too. Install its root on each of your machines, and delete the old one in Keychain Access:

```
ssh superseo 'cd /opt/superseo/infra && docker compose exec -T caddy cat /data/caddy/pki/authorities/local/root.crt' > superseo-root.crt
sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain superseo-root.crt
```

On a phone, send it the file and trust it in its settings.

## 7. Looking at it, and sending on (20 minutes)

1. Open `https://superseo.codonic.dev` and `https://admin.superseo.codonic.dev`, and sign in to both.
2. The Mac mini: on Accounts the runner is seen again within some minutes. It needs nothing.
3. Accounts with a cloud profile: when the volume is new, the profiles are gone. Sign in to each again from Accounts.
   Until then they work on the Mac mini.
4. **The reconciling job.** Everything is as it was at the time of the backup. In the main app read each standing approval,
   all of which are paused, and resume or end it. Give again what was given after the backup. Look at what waits to leave,
   and at each item marked "unknown".
5. Tell the people who use it the time of the backup, and that what they did after it is gone.
6. **Mac.** Now sending. After a restore:

   ```
   infra/backup/restore.sh --sending-on
   infra/backup/restore.sh --drop-old
   ```

   Leave `--drop-old` until you are satisfied with the restored database (it removes the previous copy kept aside). With the old volume there was no restore, and it is `infra/deploy.sh --switch OUTBOUND on`.

## 8. Afterwards (15 minutes)

**Mac.** A first backup from the new server now and not tonight, the lock of the bucket, a restore of what was just made,
and the secrets with their new settings into the password manager:

```
ssh superseo 'systemctl start superseo-backup.service && systemctl list-timers "superseo-*"'
infra/backup/bucket.sh --check
infra/restore-drill.sh
infra/secrets/secrets.sh save
```

- The dashboards, `https://admin.superseo.codonic.dev:3000`: no alert is left. The outside checker sees the names and the heartbeat.
- Delete the old server at Hetzner. Delete the old volume only after the drill passed.
- **If someone was in the old server**, change every key that was on it. At each provider make a new key and end the old
  one: the R2 key, the mail key and its report secret, the Google sign-in secret, the push token, the addresses of the
  checker. Each goes in with `infra/secrets/secrets.sh put <name>`. Then `infra/secrets/secrets.sh change <name>` for
  `master_key` and `pass_signing_key`, each with its `finish`, and for `session_secret`, `postgres_password`,
  `database_url_api`, `database_url_admin`, `database_url_worker`, `database_url_backup`, `redis_url`, `grafana_password`,
  `searxng_secret` and the two keys of the broker. The keys of model providers and the connections of the organizations were in the database:
  set them anew in the admin app and on Connections.
- Write down how long each part took, and correct this file where it was wrong.

## The very first time

There is no backup and nothing in the password manager yet. Parts 1, 2, 3 and 6 are the same. These differ.

**Part 0.** Make the key of the backup, on the Mac and nowhere else. Its file goes into the password manager and onto the
offline copy. The line `Public key:` that it prints is `BACKUP_PUBLIC_KEY`:

```
age-keygen -o ~/.config/superseo/backup.key
```

Make the two buckets at R2, in the account whose id the page shows. The second line asks for an API token of Cloudflare:

- `superseo-files` by hand on the page of R2, with the rule for uploads from the browser (CORS) that lets
  `https://superseo.codonic.dev` use PUT and GET.
- The bucket for backups with its lock: `infra/backup/bucket.sh <account id> superseo-backups`

Then an R2 access key for the server: "Object Read & Write", for these two buckets alone.

**Part 4.** Instead of `secrets.sh load`: fill in each empty line of `/opt/superseo/infra/.env` after the first `--prepare`
(its comments say what each is), except the digests and the three public keys. Run `--prepare` again. Then:

```
infra/secrets/secrets.sh make
infra/secrets/secrets.sh put r2_key
infra/secrets/secrets.sh put signin_google_secret
infra/secrets/secrets.sh put mail_key
infra/secrets/secrets.sh put mail_report_secret
infra/secrets/secrets.sh put push_token
infra/secrets/secrets.sh put heartbeat_url
infra/secrets/secrets.sh put backup_heartbeat_url
infra/secrets/secrets.sh put pushover_user
infra/secrets/secrets.sh put pushover_token
infra/secrets/secrets.sh list
infra/secrets/secrets.sh save
```

`put dns_token` too, when `ADMIN_CERTIFICATES=cloudflare`.

**Part 5** is left out: `infra/deploy.sh` makes the empty database.

**Part 7.** Sending is on from the start, or `OUTBOUND=off` until you want it. After the first deploy nobody is the owner of
the platform yet. **Server**, in `/opt/superseo/infra`, once. It does nothing when there is an owner:

```
docker compose exec -T postgres psql --username=postgres --dbname=superseo --command "insert into platform_staff (email, role) select '<your email address>', 'owner' where not exists (select from platform_staff where role = 'owner')"
```

Sign in to `https://admin.superseo.codonic.dev` with that address, which makes you the owner. Then the same `infra/deploy.sh`
line again, which now writes the release record. Set a key of each model provider:

```
docker compose run --rm ops call provider.key_set --provider anthropic
docker compose run --rm ops call provider.key_set --provider gemini
```

Each reads the key from what you type: paste it, press Enter, and then Ctrl-D.

For the smoke test, make an organization of its own with one product, and make an API token there with the level "operate" on
Agent logins. Then on the Mac: `infra/secrets/secrets.sh put smoke_token`. It lasts 90 days at most.
