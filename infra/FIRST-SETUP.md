# The first setup, from top to bottom

You have a Mac, this repository and a new, empty server at Hetzner. At the end the platform runs, you are its owner, the
first organization is in it, a backup was restored once as a rehearsal, the Mac mini works as a runner, and the app is on
your phone. Do the parts in their order: each needs what the one before it made.

Count on a day for the accounts of part 1, because some of them ask for a review or a payment, and on half a day for the rest.

**How to read this.**

- A line in a grey box is typed as it stands. What is in `<angle brackets>` you fill in, without the brackets.
- **Mac** means a terminal on your own machine, in the folder of this repository. **Server** means a line on the server.
- "You see" says what has to be there before you go on. If it is not, stop there. What breaks off can be run again.
- No secret is ever typed into a command, a chat or a file of the repository. Where one is asked for, it is not shown.

When a server that already ran is lost, this is the wrong file: take [rebuild.md](rebuild.md).

| Part | | Time |
|---|---|---|
| [0](#0-the-mac-and-the-release) | The Mac, and whether this release can start | 30 minutes |
| [1](#1-the-accounts) | The accounts, and which value goes where | A day, with waiting |
| [2](#2-the-server-and-its-volume) | The server and its volume | 15 minutes |
| [3](#3-the-private-network-and-ssh) | The private network and SSH | 15 minutes |
| [4](#4-docker) | Docker | 5 minutes |
| [5](#5-the-images) | The images | 1 hour, mostly waiting |
| [6](#6-the-names) | The names in the DNS | 10 minutes |
| [7](#7-the-settings-and-the-secrets) | The settings and the secrets | 30 minutes |
| [8](#8-the-first-deploy) | The first deploy | 20 minutes |
| [9](#9-the-first-person-of-the-team-you) | You, as the owner of the platform | 10 minutes |
| [10](#10-the-keys-in-the-admin-app) | The model providers and the provider applications | 30 minutes |
| [11](#11-the-watching) | The watching, with one page tried | 30 minutes |
| [12](#12-the-first-backup-and-its-restore-drill) | The first backup and its restore drill | 20 minutes |
| [13](#13-the-first-organization) | The first organization, and the smoke test whole | 30 minutes |
| [13b](#13b-the-paid-plans-nimerpay) | The paid plans, first with test money. It holds nothing else up | 2 hours, and later 1 hour for real money |
| [14](#14-the-runner-on-the-mac-mini) | The runner on the Mac mini, with its first signed release | 1 hour |
| [15](#15-the-phone-app) | The phone app | 2 hours |
| [16](#16-watch-this-the-first-time) | What was never run against the real thing | The first weeks |

## 0. The Mac, and the release

**Mac.** The programs. Docker is Docker Desktop or another program that gives the command `docker` with Compose and Buildx:

```
brew install age gh git jq rsync openssl@3 lima
docker buildx version
node --version
corepack enable
```

You see a version of Buildx, and Node 22.18 or newer. One package that this repository needs, the SDK of NimerPay, is in a
repository that is private: `roeehrl/nimerpay`. The Mac has to be able to read it, with your own sign-in at GitHub:

```
gh auth login
gh auth setup-git
git ls-remote https://github.com/roeehrl/nimerpay.git HEAD
```

You see one line with a commit. **Without that right nothing installs here, and no image is built.** A Mac that has an ssh key for it in place
of that sign-in puts `GIT_CONFIG_COUNT=0` before the second line below. Then the repository, and what it needs:

```
git fetch origin && git checkout main && git pull
bash scripts/install.sh
mkdir -p ~/.config/superseo && chmod 700 ~/.config/superseo
```

**Can this release start?** A release refuses to start while a part of it is unbuilt. It is better to know that now than
in part 8. **Mac:**

```
cat services/api/src/routes/unbuilt.generated.json services/worker/src/jobs/unbuilt.generated.json packages/connectors/src/providers/unbuilt.generated.json
cat apps/app/unbuilt.generated.json apps/admin/unbuilt.generated.json
node scripts/check-environment.ts
git ls-files infra/.env.example
```

You see: only empty lists in the first line, so that every server starts. Empty lists in the second, or at least neither
`SignIn` nor `SignInLink` in them, and in the admin app not one of the screens that parts 10 to 14 name. Nothing from the third.
The name of the file from the fourth: without it in git, part 7 cannot copy it to the server. **If one of these is not
so, the build is not finished: do part 1 meanwhile, and nothing after it.**

**The key of the backups.** It is made here and is never on the server. Whoever loses it cannot open one backup. On Homebrew `age 1.4+`, pass `-pq=false` to generate a classic X25519 `age1...` recipient compatible with container `age 1.2.1` (omit `-pq=false` on older `age`):

```
age-keygen -pq=false -o ~/.config/superseo/backup.key && chmod 600 ~/.config/superseo/backup.key
```

You see `Public key: age1...`. Write that down as `BACKUP_PUBLIC_KEY`. Put the file into the password manager, and a second
copy onto something that is kept offline.

## 1. The accounts

For each: what to make there, which value to write down, and where it goes later. Keep all of them in the password manager.
"The return address of a connection" is always `https://api.<base-domain>/connect/<name>/return`, letter for letter.

### 1.1 Needed for the first start

| Account | Make there | Value | Goes to |
|---|---|---|---|
| **Hetzner** | A project. The server itself comes in part 2 | | |
| **The DNS host of `<base-domain>`** | Nothing yet. Look which one it is. When it is Cloudflare, make an API token with "Zone: DNS: Edit" for this zone alone: the admin names then get ordinary certificates | The token | Secret `dns_token`, and `ADMIN_CERTIFICATES=cloudflare`. For any other host: neither, and `internal` |
| **Tailscale** (the private network) | An account. Install its app on the Mac and on your phone, and sign in on both | | |
| **GitHub**, for the images | Settings, Developer settings, Personal access tokens, Tokens (classic): one with `read:packages` and nothing else. The registry takes no other kind of token | The token | `docker login` in parts 4 and 14 |
| **Cloudflare R2** (files and backups) | See 1.2 | Four values | `R2_ACCOUNT` and the two bucket names in the settings, secret `r2_key` |
| **Brevo** (the platform's own mail and alert SMTP) | See 1.3 | Four values | `PAGER_MAIL_USER` in the settings, secrets `mail_key`, `mail_report_secret` and `pager_mail_key` |
| **Google**, for signing in | See 1.4 | Two values | `SIGNIN_GOOGLE_CLIENT` in the settings, secret `signin_google_secret` |
| **Expo** (push to the phones, and the builds of the phone app) | An account, and a project named `superseo` in it. Under Access tokens make a token, and turn on the enhanced push security there | The project's id. The token | The id: part 15. The token: secret `push_token` |
| **Pushover** (what rings at night) | An account, and its app on your phone. In the phone's settings let it ring through silence ("critical alerts"). On the page: "Create an Application" | The user key. The application's token | Secrets `pushover_user` and `pushover_token` |
| **An outside checker**, such as Healthchecks.io beside an uptime service, or one that does both | Seven checks: see part 11. Make the two heartbeats now, since their addresses are secrets | Two addresses | Secrets `heartbeat_url` and `backup_heartbeat_url` |
| **Anthropic** and **Google Gemini** (the models) | An API key at each, on an account that pays. Set a limit of spending at each provider too | Two keys | The `ops` tool, part 10 |

### 1.2 Cloudflare R2

1. Turn R2 on. The account id on its page is `R2_ACCOUNT`.
2. **The bucket for files.** On the page make `superseo-files`, with the location "Automatic". Do not choose a jurisdiction: such a
   bucket has another address, which the platform does not call. In its Settings, under CORS Policy, on the tab JSON, put this in, so
   that the page of the app can upload to it:

   ```json
   [
     {
       "AllowedOrigins": ["https://<base-domain>"],
       "AllowedMethods": ["GET", "PUT"],
       "AllowedHeaders": ["Content-Type"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

3. **The bucket for backups.** Under My Profile, API Tokens, make a token with the permission "Workers R2 Storage: Edit" for
   this account, for today alone. **Mac.** It asks for that token, makes the bucket, locks `database/` and `deletions/` for 35 days
   (and deletes them after 36 days so lifecycle expiry does not race the lock boundary), and locks `log-hashes/` indefinitely:

   ```
   infra/backup/bucket.sh <account id> superseo-backups
   ```

   You see that the bucket is there and locked. Delete the token at Cloudflare. It must never be on the server.
4. **The key of the server.** On the page of R2, Manage API Tokens: "Object Read & Write", for the two buckets `superseo-files` and
   `superseo-backups` alone. Write down the access key id and the secret access key. They are the secret `r2_key`.

### 1.3 Brevo

1. Under **Senders, Domains & Dedicated IPs → Domains**, add and authenticate `<base-domain>`. Put its DKIM, Brevo code, and DMARC records into the DNS zone of `<base-domain>` as they stand. Leave open and click tracking **off**: they would rewrite the links that people sign in with.
2. Under **Security → Authorized IPs**, once the server exists (part 2), add its public IPv4 address (or turn unrecognized-IP blocking off). Otherwise Brevo refuses API calls from the new server with `401 unauthorized`.
3. Under **SMTP & API → API Keys**, create an API key (`xkeysib-...`). It is `mail_key`.
4. Under **SMTP & API → SMTP**, write down the **SMTP Login** (such as `<id>@smtp-brevo.com`: it is `PAGER_MAIL_USER`) and create an **SMTP Key** (`xsmtpsib-...`: it is `pager_mail_key`, used by Grafana for alert emails).
5. Generate a Bearer token with `openssl rand -hex 24`: it is `mail_report_secret`. Register the transactional webhook `https://api.<base-domain>/hooks/brevo` with Bearer authentication (in **Transactional → Email → Settings → Webhooks**, or via `POST https://api.brevo.com/v3/webhooks` with `"type": "transactional"`, `"auth": { "type": "bearer", "token": "<mail_report_secret>" }`, and `"events": ["sent", "delivered", "hardBounce", "softBounce", "blocked", "spam", "invalid", "error", "unsubscribed"]`).
6. Choose `MAIL_FROM` (such as `SuperSEO <notices@<base-domain>>`) and `PAGER_MAIL_FROM` (a bare address such as `alerts@<base-domain>`).

### 1.4 Google, for signing in

In the Google Cloud console make a project for the sign-in alone. It asks for a name and an address and for nothing else of a
person, so it can be published without a review, and it stays apart from the one of 1.5.

1. Google Auth Platform: the name of the app, your address, the audience External, and then "Publish app".
2. Clients, "Web application". Two authorized redirect addresses:

   ```
   https://api.<base-domain>/auth/callback/google
   https://admin-api.<base-domain>/auth/callback/google
   ```

3. The client id is `SIGNIN_GOOGLE_CLIENT`, and the client secret is `signin_google_secret`.

### 1.5 Google, for the connections

A second project, for Search Console, Analytics, Gmail, YouTube, the Chrome Web Store and Postmaster Tools.

1. **Enable these** under APIs & Services: Google Search Console API, Google Analytics Data API, Google Analytics Admin API, Gmail
   API, YouTube Data API v3, Chrome Web Store API, Gmail Postmaster Tools API, PageSpeed Insights API, Chrome UX Report API, Cloud
   Pub/Sub API.
2. **The audience** decides how long a connection lasts:

   | Your address belongs to | Choose | What it means |
   |---|---|---|
   | A Google Workspace of yours | Internal | No review, and nothing ends. Only accounts of that Workspace can be connected |
   | An ordinary Google account | External, and "Publish app" | Without a review Google shows a warning before the consent, and lets in few people. **Never leave it at "Testing": every connection made then ends after 7 days** |

   Before a customer who is not you connects a mailbox, Google has to review the app (chapter 25 section 14).
3. **Data access.** Add these scopes:

   ```
   openid
   https://www.googleapis.com/auth/userinfo.email
   https://www.googleapis.com/auth/webmasters.readonly
   https://www.googleapis.com/auth/analytics.readonly
   https://www.googleapis.com/auth/gmail.readonly
   https://www.googleapis.com/auth/gmail.send
   https://www.googleapis.com/auth/gmail.modify
   https://www.googleapis.com/auth/youtube.upload
   https://www.googleapis.com/auth/youtube.force-ssl
   https://www.googleapis.com/auth/chromewebstore.readonly
   https://www.googleapis.com/auth/postmaster.traffic.readonly
   ```

4. **Clients**, "Web application", with one redirect address for each of the six: `<name>` is `google_search_console`,
   `google_analytics`, `gmail`, `youtube`, `chrome_web_store` and `google_postmaster`. The client id and its secret are the parts
   `client_id` and `client_secret` of the app `google`.
5. **Credentials, API key**, restricted to the YouTube Data API, the PageSpeed Insights API and the Chrome UX Report API. It is the part
   `api_key`.
6. **The notices of Gmail.** In Pub/Sub, still in this project:
   - A service account, such as `gmail-notices`. Its address is the part `push_account`.
   - A topic, such as `gmail`. Let `gmail-api-push@system.gserviceaccount.com` publish to it ("Pub/Sub Publisher"). Its whole name,
     `projects/<project>/topics/gmail`, is the part `push_topic`.
   - A subscription of the topic, of the kind Push, to `https://api.<base-domain>/hooks/gmail`. Turn authentication on, with that
     service account, and with the audience `https://api.<base-domain>/hooks/gmail`. The audience is the part `push_audience`.

### 1.6 The other provider applications

Each of these belongs to the platform and is set once, in part 10. None is needed for the first start: leave one out, and
what it serves shows "not connected".

| Application | Make there | The parts to write down |
|---|---|---|
| **GitHub App** | See 1.7 | `client_id`, `client_secret`, `slug`, `private_key`, `webhook_secret` |
| **LinkedIn** | At developer.linkedin.com an app, which needs a company page. Add the products "Sign In with LinkedIn using OpenID Connect" and "Share on LinkedIn". Return address with `linkedin` | `client_id`, `client_secret` |
| **Threads** | At developers.facebook.com an app with the use case for the Threads API, and the permissions `threads_basic`, `threads_content_publish`, `threads_manage_replies`, `threads_read_replies`, `threads_keyword_search`. Return address with `threads`. Add your own profile as a Threads tester and accept it there. Other people need Meta's review | The id and the secret of the Threads app, not of the Meta app, as `client_id` and `client_secret` |
| **Web search** | Nothing. The platform runs its own SearXNG, which is free and starts with the rest. In Connectors it says "Needs no key" | None |
| **Stack Exchange** | At stackapps.com an app | Its key, as one text |
| **Product Hunt** | An application, and in it a developer token | The token, as one text |
| **DataForSEO** (places in stores and searches) | An account with some credit | `<login>:<password>` of its API, as one text |
| **NimerPay** (paid plans) | [A part of its own](#13b-the-paid-plans-nimerpay): nothing is needed for the first start | |

**Mastodon** needs nothing: the platform registers itself at each server. **X, Bluesky, dev.to, Bing, App Store Connect, Google Play,
Cloudflare's logs, keyword data and the alert service for Reddit** belong to an organization, and are given on its Connections
page (part 13). X asks for an app of your own with credit at developer.x.com. When connecting the Reddit alert service (f5bot), point its webhook to `https://api.<base-domain>/hooks/reddit_alert_service` with the `connection` and `token` query parameters shown for that connection (if you later change domains, see [runbooks/changing-domains.md](runbooks/changing-domains.md)).

### 1.7 The GitHub App

Under Settings, Developer settings, GitHub Apps, "New GitHub App", in the account that will own it:

| Field | Value |
|---|---|
| Name | One that is free at GitHub. The word at the end of its address, `github.com/apps/<slug>`, is the part `slug` |
| Homepage | `https://<base-domain>` |
| Callback URL | `https://api.<base-domain>/connect/github/return` |
| Expire user authorization tokens | On |
| Request user authorization (OAuth) during installation | **On**. The setup address is then closed, which is right |
| Webhook | Active. `https://api.<base-domain>/hooks/github`, with a secret that you make with `openssl rand -hex 32`. It is the part `webhook_secret` |
| Repository permissions | Read and write: Contents, Pull requests, Issues, Discussions, Workflows. Read: Administration, Actions, Metadata |
| Events | Discussion, Discussion comment, Issue comment, Issues, Pull request, Push, Release, Repository, Star, Workflow run |
| Where it can be installed | "Only on this account" while all repositories are yours |

After "Create": write down the client id, make a client secret, and make a private key. It comes as a `.pem` file, and its whole text is
the part `private_key`.

### 1.8 The stores, for the phone app

| Account | Make there | Goes to |
|---|---|---|
| **Apple Developer Program** (paid, some days of waiting) | The membership. For the reading of store numbers, later, an App Store Connect API key | Part 15 signs in with it. The key: Connections, part 13 |
| **Google Play Console** (paid once) | The account. Read what it asks of a new personal account before an app may be public | Part 15. For store numbers a service account: Connections |
| **Firebase** (push to Android) | A project with an Android app of the package `dev.codonic.superseo` (permanent native ID; does not change when `BASE_DOMAIN` changes). Download `google-services.json`. Under Settings, Service accounts, generate a new private key | Both files: part 15 |

## 2. The server and its volume

In the console of Hetzner, all three in one location:

1. **Firewall** `superseo`. Inbound, and nothing else: TCP 80 and TCP 443 from anywhere, UDP 41641 from anywhere, and for the next half
   hour TCP 22 from your own address. Docker opens its ports past a firewall on the server itself, so this one is what counts.
2. **Volume** of 40 GB, new, without formatting it.
3. **Server**: 4 cores and 8 GB with an x86 processor, Debian 13, with your SSH key, the firewall and the volume. For an Arm server
   the images have to be built for it: part 5.

Write down its address on the internet: `<public address>`. **Mac:**

```
ssh root@<public address>
```

**Server.** The updates, and the name of the volume, such as `/dev/sdb`. It is the one of 40 GB with nothing mounted:

```
apt-get update && apt-get --yes full-upgrade
lsblk -o NAME,SIZE,FSTYPE,LABEL,MOUNTPOINT
```

This deletes everything on it, so look twice at the name:

```
mkfs.ext4 -L superseo <the volume, such as /dev/sdb>
```

```
mkdir -p /mnt/superseo
echo 'LABEL=superseo /mnt/superseo ext4 defaults,discard,nofail 0 2' >> /etc/fstab
systemctl daemon-reload && mount /mnt/superseo && findmnt /mnt/superseo
mkdir -p /mnt/superseo/pgdata /mnt/superseo/profiles /mnt/superseo/watched
chown 999:999 /mnt/superseo/pgdata && chown 10001:10001 /mnt/superseo/profiles
chmod 700 /mnt/superseo /mnt/superseo/pgdata /mnt/superseo/profiles
chmod 755 /mnt/superseo/watched
```

You see the volume at `/mnt/superseo` from `findmnt`. If Hetzner put a line of its own for the volume into `/etc/fstab`, delete that line.

## 3. The private network and SSH

**Server.** The last line prints an address. Open it on the Mac and sign in:

```
curl -fsSL https://pkgs.tailscale.com/stable/debian/trixie.noarmor.gpg -o /usr/share/keyrings/tailscale-archive-keyring.gpg
curl -fsSL https://pkgs.tailscale.com/stable/debian/trixie.tailscale-keyring.list -o /etc/apt/sources.list.d/tailscale.list
apt-get update && apt-get install --yes tailscale
tailscale up --hostname superseo
```

In the Tailscale console turn "key expiry" off for this machine: otherwise you lock yourself out in half a year. Then its private
address, `<private address>`, which begins with 100:

```
tailscale ip -4
```

Docker may start before that address is there. This lets it open its ports all the same. Then SSH with keys only:

```
echo 'net.ipv4.ip_nonlocal_bind = 1' > /etc/sysctl.d/60-superseo.conf && sysctl --system | grep nonlocal
printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\n' > /etc/ssh/sshd_config.d/60-superseo.conf
sshd -t && systemctl reload ssh
```

**Mac.** Every script of `infra/` calls the server `superseo`. Put this into `~/.ssh/config`:

```
Host superseo
  HostName <private address>
  User root
  ServerAliveInterval 30
```

```
ssh superseo hostname
```

You see `superseo`, or the name the server was given. **Only when that answered**, take TCP 22 out of the firewall at Hetzner. Then try
that the old way is closed. This has to end without an answer:

```
ssh -o ConnectTimeout=5 root@<public address>
```

## 4. Docker

**Server** (`ssh superseo`):

```
apt-get install --yes ca-certificates curl rsync jq python3 openssl
install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian trixie stable" > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install --yes docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
docker run --rm hello-world | grep Hello && docker image rm hello-world
timedatectl show --property=NTPSynchronized
```

You see "Hello from Docker!" and `NTPSynchronized=yes`. Sign-in codes and all times hang on that clock.

**Container firewall rules.** `internal: true` blocks the internet but not the host gateway, and Docker bridges can still
reach private, link-local and cloud-metadata addresses. Install persistent `iptables` rules (applied after Docker starts):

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
iptables -t nat -C POSTROUTING -s 100.64.0.0/10 -d 172.16.0.0/12 -o br-+ -j ACCEPT 2>/dev/null ||
  iptables -t nat -I POSTROUTING 1 -s 100.64.0.0/10 -d 172.16.0.0/12 -o br-+ -j ACCEPT
iptables -C DOCKER-USER -o tailscale0 -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT 2>/dev/null ||
  iptables -I DOCKER-USER 1 -o tailscale0 -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
iptables -C FORWARD -i br-+ -o tailscale0 -m conntrack --ctstate NEW -j DROP 2>/dev/null ||
  iptables -I FORWARD 1 -i br-+ -o tailscale0 -m conntrack --ctstate NEW -j DROP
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

You see the DROP rules for `169.254.0.0/16`, `10.0.0.0/8`, `172.16.0.0/12` (outside `br-+`), `192.168.0.0/16` and
`100.64.0.0/10` in `DOCKER-USER`, the NEW-connection DROP rules in `INPUT`, and the three Tailscale rules preserving real
client IPs into Caddy (`nat POSTROUTING`, `DOCKER-USER` `ESTABLISHED,RELATED`, and `FORWARD` `NEW` drop). After part 8, verify
from inside a container that `169.254.169.254:80` and the bridge gateway's SSH port cannot be reached.

Then **on the server and on the Mac**, with your name at GitHub and the token of part 1:

```
docker login ghcr.io
```

You see "Login Succeeded" on both.

## 5. The images

A deploy takes the images of one commit of `main`, which the build has made and tested. `<registry>` is `ghcr.io/<owner>/<repository>`,
in small letters.

**The key for the build, before the first push.** The build has no sign-in of yours, so it gets a key that can read `roeehrl/nimerpay` and
nothing else. **Mac:**

```
ssh-keygen -t ed25519 -N '' -C superseo-build -f ~/.config/superseo/nimerpay-key
gh repo deploy-key add ~/.config/superseo/nimerpay-key.pub --repo roeehrl/nimerpay --title superseo-build
gh secret set NIMERPAY_REPOSITORY_KEY --repo <owner>/<repository> < ~/.config/superseo/nimerpay-key
gh repo deploy-key list --repo roeehrl/nimerpay
```

You see the key with `read-only`. It has to be a secret of the repository and not of an environment, because nearly every job installs the packages.
Put the file into the password manager. Then delete it, unless you build images on this Mac. A pull request from somebody else's fork gets no
secret, so its checks cannot run: that is so on purpose.

**The private packages at GitHub, before the first push.** The image `app` holds NimerPay's SDK, and so do the cached layers of all three.
Because this repository is public, a package that a workflow creates with the repository's own token starts as public, and **GitHub cannot make
a public package private again**. So the owner creates every package empty and private first, and the build signs in with a token of the owner's
instead of the repository's (which also keeps forks from reading them).

1. At GitHub, under Settings, Developer settings, Personal access tokens, Tokens (classic): make a token with `write:packages` and
   `delete:packages` (the build pushes with it and drops old `unchecked/` images with it). Save it as a secret of the repository. **Mac:**

   ```
   gh secret set PACKAGES_TOKEN --repo <owner>/<repository>
   ```

2. Sign in to `ghcr.io` on the **Mac** with that token, then create the seven packages (`app`, `broker`, `web`, `unchecked/app`,
   `unchecked/broker`, `unchecked/web` and `runner`), each empty, private and tagged `:private`:

   ```
   docker login ghcr.io
   REGISTRY=<registry> bash scripts/ci/images.sh private
   ```

   You see `is there, and a stranger cannot read it` for every one. At GitHub, under Packages, confirm that each says "Private". Leave
   "Manage Actions access" empty: the workflows use `PACKAGES_TOKEN`, not the repository's token.

**The build at GitHub** is the files of `.github/workflows/`. "Main" runs at every push to `main`, and nothing has to be turned on.

For an Arm server, first set the variable `PLATFORM` to `linux/arm64` in the repository's Settings, Secrets and variables, Actions, Variables.
At GitHub, under Actions, "Main" runs for about an hour. You see every job green, and under Packages the images `app`, `broker` and `web`.

The build refuses to push to any package that lacks the `:private` tag or that a stranger can read, and stops with "Everybody can read the package"
if one is public. **GitHub cannot make a public package private again.** If that ever happens: delete it at once (under Packages: its settings,
Delete this package), treat NimerPay's SDK code as published if an image or cached layer was pushed to it ([runbooks/secret-leaked.md](runbooks/secret-leaked.md)),
and create it anew with `bash scripts/ci/images.sh private`. The server signs in to pull them with the `read:packages` token (part 4).

**Required checks on `main`.** Chapter 26 section 16 holds back merges until the checks pass. **Mac**, once the first run of
"Change" and "Flows" has reported its check names:

```sh
gh api --method POST repos/<owner>/<repository>/rulesets --input - <<'JSON'
{
  "name": "main-required-checks",
  "target": "branch",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["refs/heads/main"], "exclude": [] } },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    {
      "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": true,
        "required_status_checks": [
          { "context": "Every check" },
          { "context": "Web builds" },
          { "context": "End to end, app" },
          { "context": "End to end, admin" },
          { "context": "What the builds hold" }
        ]
      }
    }
  ]
}
JSON
```

The job `Every check` aggregates `Plan`, `Lint and rules`, `Types`, all test shards, `What is generated`,
`Callers of the last release`, `Security (secrets and packages)`, and `Evaluations` (when a change touches an agent or
suite). If you also want browser-jail isolation checks to gate merges, add the matrix contexts
`Isolation of the browser (...)` shown in the Actions check list.

**The `evaluations` and `nightly` environments.** The agent evaluation gate on pull requests (`change.yml`) uses the
GitHub environment `evaluations`; the nightly (`nightly.yml`) and monthly (`monthly.yml`) live checks use `nightly`.
Both call real paid providers, so restrict them to trusted branches and set spending caps at Anthropic and Gemini first.
**Mac:**

```sh
gh api --method PUT repos/<owner>/<repository>/environments/evaluations
gh secret set ANTHROPIC_API_KEY --env evaluations --repo <owner>/<repository>
gh secret set GEMINI_API_KEY --env evaluations --repo <owner>/<repository>
gh variable set EVALUATION_BUDGET_USD --env evaluations --body 5 --repo <owner>/<repository>

gh api --method PUT repos/<owner>/<repository>/environments/nightly
gh secret set ANTHROPIC_API_KEY --env nightly --repo <owner>/<repository>
gh secret set GEMINI_API_KEY --env nightly --repo <owner>/<repository>
gh secret set LIVE_CHECKS --env nightly --repo <owner>/<repository>
gh variable set NIGHTLY_EVALUATION_MICROS --env nightly --body 5000000 --repo <owner>/<repository>
gh variable set MONTHLY_EVALUATION_MICROS --env nightly --body 50000000 --repo <owner>/<repository>
```

`LIVE_CHECKS` holds the JSON object of read-only credentials consumed by `scripts/ci/live/suite.ts`. In the repository's
Settings, Environments, limit `nightly` to the `main` branch. Then trigger each workflow once from the Actions tab
(`gh workflow run nightly.yml --ref main` and `gh workflow run monthly.yml --ref main`) and confirm the model, connector,
and evaluation jobs complete cleanly with their cost summary on the run page.

Then the commit that you deploy:

```
git pull && git rev-parse HEAD
```

It is `<commit>` from here on.

**Without GitHub's build**, the same images are made on the Mac. First make sure the packages exist as private (`images.sh private` above),
sign in with a token that may write packages, and name the key from above and the processor of the server:

```
NIMERPAY_REPOSITORY_KEY_FILE=~/.config/superseo/nimerpay-key REGISTRY=<registry> PLATFORM=linux/amd64 bash scripts/build-images.sh --release <commit> --push
```

You see three lines with a digest. These images did not pass the tests of the build.

## 6. The names

At the DNS host of `<base-domain>`, beside the records of Brevo:

| Name | Type | Value |
|---|---|---|
| `<base-domain>` | A | `<public address>` |
| `api.<base-domain>` | A | `<public address>` |
| `runner.<base-domain>` | A | `<public address>` |
| `admin.<base-domain>` | A | `<private address>` |
| `admin-api.<base-domain>` | A | `<private address>` |

No AAAA record. At Cloudflare each is "DNS only", with a grey cloud: the server gets its own certificates. **Mac:**

```
dig +short <base-domain> api.<base-domain> runner.<base-domain> admin.<base-domain> admin-api.<base-domain>
```

You see the public address three times and the private one twice. Some home routers hide a private address: then set another DNS
server on the Mac, or the one of Tailscale.

## 7. The settings and the secrets

**Mac.** The files go to the server, with an empty file of settings:

```
infra/deploy.sh --prepare <commit>
```

You see "Now fill in what is empty in /opt/superseo/infra/.env". **Server:**

```
nano /opt/superseo/infra/.env
```

Fill in these. Everything else stays as it is, and so do the three digests, `WEBPUSH_PUBLIC_KEY`, `BROKER_PUBLIC_KEYS` and `BROKER_PASS_KEYS`,
which the next lines write by themselves:

| Line | Value |
|---|---|
| `REGISTRY` | `<registry>` |
| `PUBLIC_ADDRESS` | `<public address>` |
| `PRIVATE_ADDRESS` | `<private address>` |
| `PRIVATE_NETWORK` | `100.64.0.0/10`, which is Tailscale's |
| `VOLUME_DIR` | `/mnt/superseo` |
| `ADMIN_CERTIFICATES` | `internal`, or `cloudflare` with the secret `dns_token` |
| `BASE_DOMAIN` | `<base-domain>` (bare host, optional port, no scheme, no path, no trailing slash). Compose derives the 5 `*_ORIGIN` vars and `DASHBOARDS_ORIGIN` from it |
| `APP_ORIGIN`, `API_ORIGIN`, `RUNNER_ORIGIN`, `ADMIN_ORIGIN`, `ADMIN_API_ORIGIN`, `DASHBOARDS_ORIGIN` | Leave commented out unless overriding an individual host (if `ADMIN_ORIGIN` uses a custom port, set `DASHBOARDS_ORIGIN` explicitly). To move domains later, see [runbooks/changing-domains.md](runbooks/changing-domains.md) |
| `DEPLOYMENT` | `production`. The live key of the payment provider is taken nowhere else, so a copy of this server never says it |
| `CANCEL_URL` | Leave it empty until part 13b |
| `R2_ACCOUNT` | The account id of 1.2 |
| `R2_BUCKET_FILES`, `R2_BUCKET_BACKUPS` | `superseo-files`, `superseo-backups` |
| `BACKUP_PUBLIC_KEY` | `age1...` of part 0 |
| `SIGNIN_GOOGLE_CLIENT` | The client id of 1.4 |
| `MAIL_FROM` | The sender of 1.3 |
| `WEB_SEARCH_ORIGIN` | Leave it as it is: `http://searxng:8080`, the service of the stack. Only who runs a SearXNG elsewhere gives its address, as `http://<private address>:8080` with no slash at the end: step 6 of [the runbook](runbooks/web-search-blocked.md) |
| `OUTBOUND` | Leave commented out (`on` is the default). Granular human approvals already gate every outbound action by default. Set `OUTBOUND=off` strictly as an emergency or restore kill switch to hold back campaign emails, posts, and browser writes (without affecting the platform's own mail) |
| `PAGER_MAIL_TO` | Where alerts go by email. **Not** an address at `<base-domain>`: when that is broken you have to hear of it. Add the line if it is not there |
| `PAGER_MAIL_FROM` | A bare address at the authenticated domain of Brevo, such as `alerts@<base-domain>`. Add the line if it is not there |
| `PAGER_MAIL_USER` | The Brevo SMTP login of 1.3, such as `<id>@smtp-brevo.com` |

**Mac.** The same line again names the images. Then what the watching needs on the server:

```
infra/deploy.sh --prepare <commit>
ssh superseo bash /opt/superseo/infra/metrics/host/install.sh
```

You see "The images of ... are named in /opt/superseo/infra/.env". Now the secrets. The first line makes those that the platform makes for
itself. Each of the others asks for one of part 1:

```
infra/secrets/secrets.sh make
infra/secrets/secrets.sh put r2_key
infra/secrets/secrets.sh put signin_google_secret
infra/secrets/secrets.sh put mail_key
infra/secrets/secrets.sh put mail_report_secret
infra/secrets/secrets.sh put pager_mail_key
infra/secrets/secrets.sh put push_token
infra/secrets/secrets.sh put heartbeat_url
infra/secrets/secrets.sh put backup_heartbeat_url
infra/secrets/secrets.sh put pushover_user
infra/secrets/secrets.sh put pushover_token
```

With `ADMIN_CERTIFICATES=cloudflare` also:

```
infra/secrets/secrets.sh put dns_token
```

```
infra/secrets/secrets.sh list
infra/secrets/secrets.sh save
```

You see each of them with today's date and none marked `empty`. The one that may be missing is `smoke_token`, which comes in part 13.
`save` asks for a passphrase and writes `superseo-secrets-<date>.tar.age` here. **Put the file and its passphrase into the password manager, a
copy offline, and delete it from the folder.** The master key is in it: with a backup and without that key, every connection has to be made anew.

## 8. The first deploy

**Mac.** It makes the empty database, starts everything in its order, gets the certificates and tries the platform:

```
infra/deploy.sh <commit> --notes 'The first release'
```

You see, one after another, the images, the database, `migrate`, the API, the edge, the worker, the broker, and at the end
"Release ... is live". Three things may be said on this first time, and are right:

- "There is no release record: the platform has no owner yet". Part 9 makes one.
- A `note` that there is no token for the smoke test. Part 13 makes it.
- `NO` at the app or at MCP, when the certificates are a minute late. Wait two minutes and run the same line again.

```
infra/deploy.sh --status
curl -sS -o /dev/null -w '%{http_code}\n' https://<base-domain>/healthz https://api.<base-domain>/readyz https://runner.<base-domain>/readyz
curl -sS -m 5 --resolve admin.<base-domain>:443:<public address> https://admin.<base-domain>/healthz
```

You see every service "healthy", three times `200`, and **no answer** from the last line: the admin app is not on the internet.

**With `ADMIN_CERTIFICATES=internal`** the admin names have certificates from the server's own authority. (If a server was
ever started with an older `web` image before the build-time CA fix, remove its `certificates` volume and rebuild so a
fresh authority is generated.) Tell the Mac to trust it:

```
ssh superseo 'cd /opt/superseo/infra && docker compose exec -T caddy cat /data/caddy/pki/authorities/local/root.crt' > superseo-root.crt
sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain superseo-root.crt
rm superseo-root.crt
```

You see the sign-in page at `https://admin.<base-domain>` with no warning, after the browser was started anew. A phone that should
open it needs the same file, trusted in its settings.

After a passing forward deploy from `origin/main` (including its smoke test), `infra/deploy.sh` creates and pushes an
annotated tag `release/<YYYY-MM-DD>` (or `release/<YYYY-MM-DD>-N` for later deploys that day) so CI's breaking-change
and old-client checks have a release baseline to compare against.

**When a service does not come up**, the deploy prints the end of its log. More of it, on the server:

```
cd /opt/superseo/infra && docker compose logs --tail 100 api
```

## 9. The first person of the team: you

Nobody may sign in to the admin app who was not invited, and nobody is there yet to invite. So the first one is written into the
database, once. **Server.** It refuses when there is an owner already:

```
cd /opt/superseo/infra
docker compose run --rm ops first-owner <your email address>
```

You see `"status": "ok"` with `"role": "owner"` and `"state": "invited"`. Open `https://admin.<base-domain>` and sign in with that address, by the emailed link or with Google. This
is also the first real email of the platform: look that it arrives, and not under spam.

**Mac.** The same deploy again. It changes nothing that runs, and writes the record that it could not write before:

```
infra/deploy.sh <commit> --notes 'The first release'
```

**Server.** From here on the `ops` tool works. It does what the admin app does, as you:

```
docker compose run --rm ops read staff.list
docker compose run --rm ops read release.list --limit 1
```

You see yourself as `owner`, `active`, and the release. A second person, later: `docker compose run --rm ops call staff.invite --email
<address> --role admin --confirm`.

## 10. The keys, in the admin app

**The models. Server**, in `/opt/superseo/infra`. Each reads the key from what you type: paste it, press Enter, then Ctrl-D. Sums are in
millionths of a dollar: this is $20 a day and $200 a month at each.

```
docker compose run --rm ops call provider.key_set --provider anthropic
docker compose run --rm ops call provider.key_set --provider gemini
docker compose run --rm ops call provider.budget_set --provider anthropic --day_budget_micros 20000000 --month_budget_micros 200000000 --confirm
docker compose run --rm ops call provider.budget_set --provider gemini --day_budget_micros 20000000 --month_budget_micros 200000000 --confirm
docker compose run --rm ops call provider.check --provider anthropic
docker compose run --rm ops call provider.check --provider gemini
docker compose run --rm ops read provider.list
```

You see both with a key, and a check that passed, which may take a minute. Both are needed: the second reader is never the provider that
wrote the text, so with one alone nothing leaves under a standing approval.

**The applications of 1.5 to 1.7.** In the admin app open Connectors. Open each application, "Set the key", and paste its parts by the names of
part 1. Only you can, after a fresh sign-in, and no page shows a key again. "Save the key and check" saves it. You see "Answering" at each after the check.
A part that the page
refuses by its name is a fault of that release: leave the part out, save the rest, and report it. Without `webhook_secret` everything of GitHub works but its notices. Set a second time, all parts of an application are given again and not only the one that changed.

**Where the prices of an answer engine's API are needed**, before one is sampled by API: it is the row `sample.api_call_prices` of
`platform_settings`, in millionths of a dollar for one call, from the engine's own price page. No screen sets it. Without it the estimate
of a sample says that the price is not known. **Server:**

```
docker compose exec -T postgres psql --username=postgres --dbname=superseo --command "select key, value from platform_settings order by key"
```

## 11. The watching

**The outside checker.** Seven checks, with its own push to your phone. It has to be outside: when the server is gone, nothing on it can say so.

| It asks | How often | It pages when |
|---|---|---|
| `https://<base-domain>/healthz` | Every minute | No 200, three times |
| `https://api.<base-domain>/readyz` | Every minute | No 200, three times |
| `https://runner.<base-domain>/readyz` | Every minute | No 200, three times |
| `https://admin.<base-domain>/healthz` | Every minute | It **does** answer |
| `https://admin-api.<base-domain>/healthz` | Every minute | It **does** answer |
| The heartbeat of the worker (`heartbeat_url`) | Expected every 5 minutes | None for 10 minutes |
| The heartbeat of the backup (`backup_heartbeat_url`) | Expected every day | None for 26 hours |

**The dashboards**: `https://admin.<base-domain>:3000`, with the user `admin`. The password is the secret `grafana_password`. **Server:**

```
cat /etc/superseo/secrets/grafana_password
```

You see five dashboards with numbers in them. **Now try a page.** An alert that was never heard is no alert. **Server**, in
`/opt/superseo/infra`:

```
docker compose stop worker
```

After 10 minutes the phone rings, through silence, and an email comes: "The worker has given no sign of life for 10 minutes". The
outside checker rings too. Acknowledge it, and start the worker again:

```
docker compose up --detach worker
```

You see "ended" some minutes later. From tomorrow on a summary comes by email every day after 06:00 UTC, on a quiet day too. **A day
without it means that the watching is broken.** More is in [metrics/README.md](metrics/README.md).

## 12. The first backup and its restore drill

**Mac.** A backup now, and not only tonight at 03:15 UTC. Then the lock of the bucket, and the rehearsal, which restores the backup into a
database of its own on the Mac, checks it and removes it. It asks for the master key: it is the text of `secrets/master_key` in the
file that `save` made, and in your password manager.

```
ssh superseo 'systemctl start superseo-backup.service && systemctl list-timers "superseo-*"'
infra/backup/bucket.sh --check
infra/restore-drill.sh --list
infra/restore-drill.sh
```

You see the two timers with their next time, that a backup can neither be overwritten nor deleted, the new backup in the list, and at the
end `PASSED`. Put the drill into your calendar for the first Monday of each month. An alert comes when none passed for 35 days.

When continuous WAL archiving (`infra/compose.wal.yml`) is enabled, schedule a physical base backup daily or weekly alongside the nightly logical dump:

```
docker compose run --rm --no-deps backup backup base-make
```

If `pg_hba.conf` does not yet allow `host replication superseo_backup` on the internal `data` network, capture `start_wal` first and pipe `pg_basebackup` instead:

```
START_WAL="$(docker compose exec -T postgres psql --username=postgres --dbname=superseo --no-align --tuples-only --command 'select pg_walfile_name(pg_current_wal_lsn());')"
docker compose exec -T postgres pg_basebackup --username=postgres --format=tar --wal-method=fetch --checkpoint=fast --pgdata=- \
  | docker compose run --rm --no-deps -T backup backup base-make --from-stdin --start-wal "$START_WAL"
```

**A backup that was never restored is no backup. Do not go on before this passed.**

## 13. The first organization

**Server**, in `/opt/superseo/infra`. It sends an invitation, good for 7 days:

```
docker compose run --rm ops call customer.invite --email <your email address> --name 'Codonic' --time_zone <such as Europe/Berlin>
```

Open the email and sign in to `https://<base-domain>`. You are the owner of the organization. Then, in this order:

1. **Notifications.** Allow push in the browser and send a test. It has to arrive as push and as email.
2. **Settings.** The time zone, since budgets begin again at its midnight. Invite the second member and set them as the backup person: a
   `stop` that you do not answer goes to them after 4 hours.
3. **Control.** The day's model budget. Begin low, at some dollars: a budget is raised in a second.
4. **Accounts.** Whether sites are signed in to in the cloud browser too is a switch of the platform, and it is off. **Server:**

   ```
   docker compose run --rm ops call switch.set --key cloud_signed_in --is_on --reason 'Signed-in work in the cloud' --confirm
   ```

   Leave it off when signed-in work should happen on the Mac mini alone (part 14).
5. **Connections.** One after another, and look at each that its check is green: GitHub, Google Search Console, Google Analytics, the
   mailbox, then the stores and the networks. For each the page says what it asks for.
6. **The first product.** Register it, answer what the learning run asks, and read its profile before you confirm it. Everything
   else rests on that profile.
7. **Agent logins**, for a coding agent of yours: its address is `https://api.<base-domain>/mcp`.

**The identity of the smoke test.** An organization of its own, so that the test sees nothing of yours. **Server**, with an address that
you can read and that is not the first one:

```
docker compose run --rm ops call customer.invite --email <another address of yours> --name 'Smoke test'
```

Sign in as that person in a private window. Pause the organization's agents on Control, so that it costs nothing. Register one
product. On Agent logins make an API token with the level "operate", for 90 days, which is the most. **Mac:**

```
infra/secrets/secrets.sh put smoke_token
infra/secrets/secrets.sh save
ssh superseo 'bash /opt/superseo/infra/test/smoke.sh'
```

You see `yes` on every line, the browser session among them. Put the day on which the token ends into your calendar.

**Turn sending on**, when you have seen what the agents write and the mailbox is connected:

```
infra/deploy.sh --switch OUTBOUND on
```

You see "OUTBOUND is on". What leaves still needs your yes, item by item, until you give a standing approval. Begin with one item to
yourself, look at it where it arrives, and give the first standing approval only after a week of such items.

## 13b. The paid plans: NimerPay

NimerPay sells the plans on its own page, and tells the platform who has which. There are two NimerPays, and they know nothing of each other: the
sandbox, with test money, and live. All of A comes first. "The console" is NimerPay's, and the word in brackets is the operation, for an agent.
What goes wrong later is in [runbooks/payments.md](runbooks/payments.md).

### A. With test money: `https://sandbox.billing.office.codonic.dev` (external NimerPay host)

**Until B4 is done, nobody but you may have an organization on this server.** Whoever has one could buy a real plan here with a test card.

1. **The product.** Console, Products: make `superseo`, with the languages Hebrew and English (`products.create`).
2. **Two keys.** Console, API keys, for `superseo` (`api_keys.create`). Each is shown once. One is for the server: into the password manager. One is named `ci`,
   and is for the build. **Mac**, where it asks for the key and does not show it:

   ```
   gh api --method PUT repos/<owner>/<repository>/environments/billing-sandbox
   gh secret set NIMERPAY_SANDBOX_KEY --env billing-sandbox --repo <owner>/<repository>
   ```

   Until it has that key, the workflow "Billing" is red. It holds no release up.
3. **The plans, here first.** NimerPay sells a plan from the moment it has it, and one that is not saved here is paid for and not given. So for each key
   under `plans:` in `billing/catalogue.yaml`, and for every plan that is added later: save it before the file is sent. A limit is a count,
   millionths of a dollar for `model_spend_day`, bytes for `files_kept`, or `null` for none. **Server**, a file `solo.json` in
   `/opt/superseo/infra`:

   ```
   {
     "key": "solo", "name": "Solo", "is_offered": false,
     "limits": {
       "products": <n>, "people": <n>, "agent_logins": <n>, "model_spend_day": <n>, "runs_at_once": <n>,
       "browser_sessions_at_once": <n>, "mailboxes": <n>, "emails_a_day": <n>, "tracked_prompts": <n>,
       "runners": <n>, "files_kept": <n>, "calls_a_minute": <n>
     }
   }
   ```

   ```
   docker compose run --rm ops call plan.save --file solo.json
   docker compose run --rm ops read plan.list
   ```

   **Do the same for `internal`**, with small limits. It is the plan of everybody who does not pay or has stopped paying, and as long as its limits
   were never saved it has none. Your own organizations then want a plan of their own: save `codonic` the same way, and give it to them with
   `docker compose run --rm ops call plan.assign --org_id <id> --plan codonic --reason 'Our own' --confirm`.
4. **The prices.** Look at them in `billing/catalogue.yaml`: they are a proposal until you say otherwise. Correct them and merge that, and at GitHub, under Actions, run "Billing" on
   `main`. It sends the plans, the page to come back to, and the address of the events. You see "sandbox is at v1 now", or "Nothing to change".
   Before any later edit during phase A, pull from the sandbox first (at the end of part B, with `NIMERPAY_SANDBOX_KEY` and `sandbox`): the pull request check and the push both refuse a stale file.
5. **The secret of the events.** Console, Webhooks: the endpoint `main` is there, and nobody has seen its secret. Roll it (`webhooks.endpoints.roll_secret`) and take the new one.
6. **The key, here.** Admin app, Connectors, NimerPay, "Set the key": `api_key` and `webhook_secret`, both together. You see "Answering", and beside it the sandbox, the product and
   an address: "Customers cancel at ...". That address goes into `/opt/superseo/infra/.env` as `CANCEL_URL`. **Server:**

   ```
   docker compose up --detach --wait caddy
   ```

7. **The events.** Console, Webhooks: "Send a test" (`webhooks.endpoints.send_test`). You see 204. Then offer the plans: `"is_offered": true` in each file of step 3, and `plan.save` again.
   It is refused as long as NimerPay does not sell the plan.
8. **Buy.** In the main app, Settings: ask for a plan, approve it, "Go to payment", and pay with a test card. Settings has the plan within a minute. Then, in the console, move that customer's clock
   (`sandbox.clock.advance`): a renewal, one that fails, a cancellation. Look at Settings each time.
9. **The proof.** Run "Billing" once more, with "proof". NimerPay plays a purchase, a failed payment, a refund, a renewal and a cancellation against this server, for each seller. The page of the
   run has one proof, for all the sellers that it names, and it is good for 30 days. **Do it before B4:** afterwards the server refuses the events of the sandbox.

### B. With real money: `https://billing.office.codonic.dev` (external NimerPay host)

1. **The product** `superseo` once more. The accounts of each seller at its card companies are connected as live accounts, and the seller's details are complete.
2. **Two keys**, live ones. That of the server is for the deployment `production` and has no end date. That of the build gets an environment in which you approve every run. **Mac:**

   ```
   gh api --method PUT repos/<owner>/<repository>/environments/billing-live --input - <<< "{\"reviewers\":[{\"type\":\"User\",\"id\":$(gh api user --jq .id)}]}"
   gh secret set NIMERPAY_LIVE_KEY --env billing-live --repo <owner>/<repository>
   gh variable set NIMERPAY_LIVE --body on --repo <owner>/<repository>
   ```

   In the repository's Settings, Environments, `billing-live`, let only the branch `main` use it.
3. **The prices**, which are now for real. Run "Billing" again and approve its job "Live". Then roll the secret of the endpoint `main` in live, as in A5.
4. **The change to real money.** Take every plan off offer (`"is_offered": false`, `plan.save`). Then in Connectors set the live key and the live secret, both together. The check says "live". Look whether the address to cancel
   at is another one: then `CANCEL_URL` as in A6. What was bought with test money ends by itself within minutes. **Never set the sandbox key on this server again.**
5. **The events.** "Send a test" in live: 204.
6. **For each seller**, on the product's page in the console: hand in the proof of A9 (`products.golive.submit_attestation`), confirm the tax points, and open it as `limited`, with a cap.
7. **One small real purchase.** Offer the plans again. Buy one from Settings, and wait for the receipt by mail. Then in the console **first end the subscription at once** (`subscriptions.cancel`, `when: now`),
   **and then refund the payment** (`payments.refund`). A refund alone leaves the plan running, and it is charged again next month. Settings says Internal. Tick `real_purchase`, and promote the product to `live`.
8. **Before the first sale** look at `https://<base-domain>/sign-in`: the link "ביטול עסקה" is there and leads to NimerPay's page. The law asks for it on the first page.
9. **If you like**, connect the repository in the console, on the Catalogue screen, with a fine-grained token for this repository alone (Contents and Pull requests, read and write). A price that is changed in the console
   then comes back as a pull request. That has never run against GitHub, so try it in the sandbox first.

After B the sandbox still sends its events to this server, which answers 400, and after three days the sandbox switches that address off. That is right. When there is a second server for trying things
out, its address takes the place of `webhooks.main.url.sandbox` in the file, with `DEPLOYMENT=staging` and the sandbox key there. New proofs are made there too.

After a push that changed something, NimerPay is one version ahead of the file. So before the next edit, **Mac**, with the key of the build typed in
(until part B is done, use `NIMERPAY_SANDBOX_KEY` and `sandbox` in place of `NIMERPAY_LIVE_KEY` and `live`):

```
read -rs NIMERPAY_LIVE_KEY && export NIMERPAY_LIVE_KEY
node scripts/ci/billing/catalogue.ts pull live
unset NIMERPAY_LIVE_KEY
```

`catalogue.ts pull` keeps the comments at the top of `billing/catalogue.yaml`. Do not run `npay catalogue pull` directly, because it drops them (and both drop comments further down).

A new plan also changes the names that the tests use: `pnpm exec npay catalogue names --out packages/testing/src/plans.generated.ts`.

## 14. The runner on the Mac mini

It does the signed-in browser work from your own address. The machine takes only a release that is signed with your key, and the
platform cannot change that.

**1. The key of the releases. Mac.** It asks for a new passphrase:

```
export OPENSSL="$(brew --prefix openssl@3)/bin/openssl"
infra/runner/sign.sh new-key 2027-1
git add infra/runner/keys/2027-1.pem && git commit -m "The key of the runner's releases" && git push
```

You see where the secret half is, `~/.config/superseo/release-keys/2027-1.key`. **Put it and its passphrase into the password manager.** Without
it no runner takes another release.

**2. The image.** It has to be built after the key was merged, because it brings the key along. When "Main" is green for that commit:

```
git pull && git tag runner/1.0.0 && git push origin runner/1.0.0
```

At GitHub "Runner" is green after about half an hour. Without GitHub's build it is
`REGISTRY=<registry> bash scripts/ci/runner-image.sh 1.0.0 <the whole commit>`.

**3. Sign it, and publish it. Mac.** The first release names the new key, so that the platform learns it:

```
infra/runner/sign.sh sign 1.0.0 "$(git rev-parse runner/1.0.0)" <registry>/runner:1.0.0 --new-key 2027-1 --channel stable
infra/runner/sign.sh check runner-1.0.0/runner.release
scp runner-1.0.0/publish.json superseo:/opt/superseo/infra/publish.json
```

You see "Signed with 2027-1". **Server**, in `/opt/superseo/infra`, first without `--confirm`. It says what it would do, and shows the
fingerprint of a key that the platform does not know yet:

```
docker compose run --rm ops call release.runner_publish --file publish.json
```

The platform trusts the first key that it is given, so this once compare it. **Mac**, the fingerprint of the public half of your key:

```
"$OPENSSL" pkey -pubin -in infra/runner/keys/2027-1.pem -outform DER | tail -c 32 | "$OPENSSL" dgst -sha256
```

**Server**, when the two are the same:

```
docker compose run --rm ops call release.runner_publish --file publish.json --confirm
rm publish.json
```

**4. The Mac mini.** Turn FileVault on in its settings: the recordings of sessions lie on its disk. Copy the folder `runner-1.0.0/install`
to it. **On the Mac mini**, in that folder:

```
sudo pmset -a sleep 0 disksleep 0 womp 1 autorestart 1
brew install lima
limactl create --name superseo mac-mini.yaml
limactl start superseo
limactl autostart enable --condition=boot superseo
limactl copy -r ../install superseo:/tmp/install
limactl shell superseo sudo docker login ghcr.io
limactl shell superseo sudo bash /tmp/install/superseo-runner install --image-kind vm --origin https://runner.<base-domain> --repository <registry>/runner
```

You see that the signature was checked, and that the runner was installed. The login in the machine is needed while the images
are private, and takes the token that may only read packages.

**5. Its sites.** It opens only what you name here, on this machine. The platform cannot change the list:

```
limactl shell superseo sudo superseo-runner sites add <a site, such as news.ycombinator.com>
limactl shell superseo sudo superseo-runner sites list
```

**6. Connect it.** In the app, on Accounts, add a runner and give it a name. The code it shows is good for 10 minutes, once:

```
limactl shell superseo sudo superseo-runner enroll
limactl shell superseo sudo superseo-runner status
```

You see the runner "online" on Accounts within seconds. Add an account, sign in to it through the live view, and close the session. Then
the test that counts: restart the Mac mini, sign in to nothing, and look that the runner comes online by itself.

Daily use and its table of errors: [services/broker/README.md](../services/broker/README.md).

## 15. The phone app

The app is built by Expo from `apps/app` and installed from a link at first. The stores come when more people than you use it.

**1. Three things in the repository**, once. If `apps/app/eas.json` is there already, look whether it says the same, and go on.

`apps/app/google-services.json` is the file of Firebase from 1.8. It has no secret in it and may be committed. In `apps/app/app.config.ts`, in
the block `android`, it is named:

```ts
googleServicesFile: './google-services.json',
```

`apps/app/eas.json`, with the project's id of part 1:

```json
{
  "cli": { "version": ">=28.5.0", "appVersionSource": "remote" },
  "build": {
    "production": {
      "node": "22.23.3",
      "pnpm": "10.28.0",
      "autoIncrement": true,
      "env": {
        "SUPERSEO_API_ORIGIN": "https://api.<base-domain>",
        "SUPERSEO_EXPO_PROJECT_ID": "<the project's id>"
      }
    },
    "preview": { "extends": "production", "distribution": "internal" }
  },
  "submit": { "production": {} }
}
```

Commit all three through the usual checks. The `.json` file with the private key of Firebase's service account is **not** one of
them: it goes to Expo below, and then into the password manager.

**2. The credentials. Mac:**

Because `nimerpay-sdk` is resolved from the private GitHub repository `roeehrl/nimerpay` during `pnpm install --frozen-lockfile` at the monorepo root, EAS needs read-only access to it before installing dependencies:

- Create a read-only deploy key for `roeehrl/nimerpay` (or reuse a dedicated read-only token scoped to that repo).
- Store it as an EAS secret (for example `NIMERPAY_DEPLOY_KEY` with visibility set to secret, or `NIMERPAY_GIT_TOKEN` for HTTPS).
- Add an `eas-build-pre-install` script in `apps/app/package.json` that configures SSH (`~/.ssh/id_ed25519` + `github.com` in `known_hosts`, or git `insteadOf` with the token) from that secret before `pnpm install` runs. Never commit the key itself.

```
cd apps/app
export SUPERSEO_API_ORIGIN=https://api.<base-domain> SUPERSEO_EXPO_PROJECT_ID=<the project's id>
npx --yes eas-cli@28.5.0 login
npx --yes eas-cli@28.5.0 project:info
npx --yes eas-cli@28.5.0 credentials --platform android
npx --yes eas-cli@28.5.0 device:create
```

`project:info` shows the project `superseo` and its id. In `credentials` choose `production`, "Google Service Account", "Manage your Google
Service Account Key for Push Notifications (FCM V1)", and upload the private key of Firebase. Without it no Android phone gets a push.
`device:create` shows a code to scan with the iPhone, which registers it. An iPhone that was not registered cannot install step 3.

**3. The first builds:**

```
npx --yes eas-cli@28.5.0 build --platform ios --profile preview
npx --yes eas-cli@28.5.0 build --platform android --profile preview
```

For iOS sign in with your Apple account when it asks, and let it make the certificate, the profile and **the key for push notifications**.
You see a link for each. Open it on the phone and install. On the iPhone turn "Developer Mode" on when it asks.

**4. On the phone.** Sign in, open Notifications, and allow push. Then send the test from the page: it has to ring on the locked phone.
Now go through [DEVICE-CHECKLIST.md](DEVICE-CHECKLIST.md) once on an iPhone and once on an Android phone. No phone was at hand when the
app was built, so this is its first test on one.

**5. The stores**, when the list is through. In App Store Connect and in the Play Console make an app for `dev.codonic.superseo` (permanent native ID; unchanged when `BASE_DOMAIN` changes):

```
npx --yes eas-cli@28.5.0 build --platform all --profile production
npx --yes eas-cli@28.5.0 submit --platform ios
npx --yes eas-cli@28.5.0 submit --platform android
```

The first goes to TestFlight and the second to a test track of Play, each with its own questions about privacy and content. For Android
Expo asks for a second service account, one that may publish at Play.

**6. Over-the-air JS updates.** For JavaScript-only changes that do not alter native modules, permissions, or the app version, publish through `infra/phone-update.sh`. Run `--dry-run` first to verify both iOS and Android Metro JS bundles export cleanly via `scripts/dev-web.sh app --export` and print the exact `eas update` command without publishing (allowed on a dirty working tree):

```
SUPERSEO_API_ORIGIN=https://api.<base-domain> SUPERSEO_EXPO_PROJECT_ID=<the project's id> \
  infra/phone-update.sh --channel preview --dry-run
```

To publish, make sure the git working tree is clean, the `eas` CLI is installed and signed in (or `EXPO_TOKEN` is set), and pass `--message`. `--channel` accepts `production` (default) or `preview`:

```
SUPERSEO_API_ORIGIN=https://api.<base-domain> SUPERSEO_EXPO_PROJECT_ID=<the project's id> \
  infra/phone-update.sh --channel production --message 'Describe the change'
```

## 16. Watch this the first time

The platform was built without one real account, without a phone and without this server. All of it was tested, but against stand-ins
that answer as the documentation of each service says. So each line here is a first time. Look at it once with your own eyes, and take
it off the list. "Look at" says where a fault would show.

**The server and its programs**

| Never run for real | Look at |
|---|---|
| Caddy getting certificates for the public names, and with a DNS token for the admin names | Part 8. `docker compose logs caddy` |
| The systemd timers of the backup and of the watching, and the ports after a restart of the server | Restart the server once: `ssh superseo reboot`. After 5 minutes `infra/deploy.sh --status` says "healthy" everywhere, and `systemctl list-timers "superseo-*"` has both |
| A deploy over the private network that breaks off, and a rollback | The second release. `infra/deploy.sh --follow`, `--rollback` |
| The rebuild on a new server within 2 hours | [rebuild.md](rebuild.md), once on purpose, before anybody depends on the platform |
| Many of the numbers behind the alerts, under real load | The dashboards after a week. An empty panel is a number that no program gives |
| Pushover through a silent phone, the summary by email, the outside checker | Part 11 |

**Cloudflare R2**

| Never run for real | Look at |
|---|---|
| The signatures of uploads and downloads, large uploads, the deletion of many files | Upload a video as an asset, look at it, export the data of the organization |
| The rule for uploads from the browser | The same upload in Safari and in Chrome. A fault is said in the browser's console as CORS |
| The locks of the backup bucket | `infra/backup/bucket.sh --check` |

**Mail, push and webhooks**

| Never run for real | Look at |
|---|---|
| Brevo: sending, its Bearer-authenticated reports, the DNS records | Send a sign-in link to Gmail, Outlook and Apple Mail. Look at the text, the spam folder and "signed by". On Notifications the delivery says "delivered" |
| Expo's push service and its receipts, web push in Chrome, Firefox, Safari and Edge | "Send a test" on Notifications, in each browser you use |
| Webhooks to an address of yours | A test webhook to an address that shows what came |

**Signing in, and coding agents**

| Never run for real | Look at |
|---|---|
| Google sign-in with a real account, on both apps | Part 9 |
| Sealing a password in the page, which needs a new browser (X25519) | Accounts, a password or an authenticator secret, in each browser you use |
| A real coding agent at `/mcp`: its sign-in, a call that waits 50 seconds, a call that needs a yes | Connect yours, and let it ask for something that needs a yes |

**Google**

| Never run for real | Look at |
|---|---|
| The consent, its renewal, and a person who unticks one permission | Each connection again after 8 days: one that ended by itself means that the app is at "Testing" |
| Whether Google lets an app without a review have the permissions of Gmail and Postmaster | The first connection of the mailbox |
| Gmail's notices through Pub/Sub | An answer to the mailbox is in the Inbox within a minute. Without the notices it comes with the next reading, minutes later |
| The quotas and the errors of PageSpeed, CrUX, Search Console and YouTube. The unit of Postmaster's spam rate | Connectors in the admin app after a day. Compare the first numbers with Google's own pages |

**GitHub**

| Never run for real | Look at |
|---|---|
| Installing the App, installing it again where it is already, and a member's own authorization | Connections, twice |
| Its notices | "Recent deliveries" on the App's page at GitHub: each with 204, and never 401 |
| A pull request, an answer in a discussion, a release text | The first of each, in a repository that does not matter |

**The other networks and services**

| Never run for real | Look at |
|---|---|
| X, LinkedIn, Threads, Bluesky, Mastodon, YouTube, dev.to: signing in, renewing, posting, reading numbers | One post on each, to an account where it does no harm. Then the connection again after its token ended: hours at some, 60 days at Threads |
| Stack Exchange takes the key in a header, as its page says. With an invented key it answered as if the key were another thing | The check in Connectors. If a good key is refused, the adapter has to send it as `key=` in the address |
| **Web search from this server's address.** The search engines may block the address of a server, for an hour or for good, and nobody can say before which of them do. It was tried from two other machines: DuckDuckGo answered, with a captcha now and then, and for some minutes after a dozen quick searches. Qwant and Yep refused from the start, so much hangs on the one engine | "Web search" in Connectors, on the first day and after a week. "Answering" is right, and under its checks stand the engines that did not. "Failing its check", or the alert "The search of the open web has not worked for 45 minutes": [the runbook](runbooks/web-search-blocked.md) |
| DataForSEO, Product Hunt, Bing, Cloudflare's logs: keys, costs and limits | The first bill against Control. DataForSEO says what each task cost |
| App Store Connect, Google Play and the Chrome Web Store, reading and writing | The first numbers against the store's own page. The first answer to a review, by hand beside it |
| **NimerPay**, with a real key: the pages, the events, the catalogue that the build sends | The first purchase in the sandbox and the first real one: the plan is in Settings within a minute, the receipt comes by mail, and at NimerPay the delivery says 204 |
| The build's key for the private repository | The first run of "Main" at GitHub: every job gets through "Node and the packages", and "Images" through its three builds |

**The models and the agents**

| Never run for real | Look at |
|---|---|
| One real call to Anthropic and to Gemini | `provider.check` in part 10 |
| The instructions of the 13 agents, the checks of texts and the second reader, with real models. The starting route of each task is a guess | Read every draft of the first two weeks, and send back what is wrong with a reason. The suites of the nightly build measure the rest |
| What a run costs against its budget | Control, every day of the first week. Runs that end as `stopped_budget` |
| The trials of a coding agent with your product | They need a separate rootless container engine (never the platform's own), a model, and a key for each coding agent (`TRIALS_ENGINE`, `TRIALS_CONTAINER`, `TRIAL_KEYS_FILE` / secret `trial_keys`). Do not pass them in `infra/compose.yml` until `services/worker/src/config.ts` accepts those variables |

**Browsers and the runner**

| Never run for real | Look at |
|---|---|
| Lima, `pmset`, the start with the machine, an update of the runner by itself, macOS's own OpenSSL | Part 14, and the second release of the runner |
| Real sites: their CAPTCHAs, their sign-in codes, passkeys, a device that has to agree | The first sign-in on each site, through the live view. The mail rule for codes was tried on invented mails alone |
| A hand-off to a person, on the phone | [DEVICE-CHECKLIST.md](DEVICE-CHECKLIST.md) |

**The apps**

| Never run for real | Look at |
|---|---|
| Anything on a real phone | [DEVICE-CHECKLIST.md](DEVICE-CHECKLIST.md) |
| Safari and Firefox. Only Chromium was used | Each page you use, once. A screen reader on one table |

Regular operational drills and their schedules: [drills.md](drills.md). Changing domains later: [runbooks/changing-domains.md](runbooks/changing-domains.md). What goes wrong later has its own page: [runbooks/README.md](runbooks/README.md).
