# The browser broker and the runner

One program that runs browser sessions, in two forms. The design is chapter 04 sections 7 and 8, chapter 24 sections
10 and 11, and chapter 25 sections 2, 3 and 6.

| | Where | Holds | Starts with |
|---|---|---|---|
| Broker | The platform's server, `src/main.ts` | Cloud profiles, sealed, on its own volume | Its two keys, as files, and the public pass keys |
| Runner | A person's machine, `src/runner/main.ts` | Profiles, secrets and recordings, all the time | A one-time code |

Both dial the API and open no port to anyone. Each session is a browser of its own in a jail of namespaces. The jail
has no network but its own loopback, and one way out: the session's proxy, a socket that the program answers. So a
page reaches neither the API nor this machine, its network or another session.

## What the broker is told

`src/config.ts` has every variable. Those to know:

| | |
|---|---|
| `RUNNER_ORIGIN` | The API. `https://`, or `http://` with a name of the container network, such as `http://api:8080` |
| `BROKER_IDENTITY_KEY_FILE`, `BROKER_SEALING_KEY_FILE` | 32 bytes in base64 each, made with `openssl rand -base64 32` |
| `BROKER_PASS_KEYS` | The public halves of the keys in the API's `PASS_SIGNING_KEY_FILE`, with commas |
| `BROKER_FILES_HOST` | The host of the file store. Not needed for R2: `*.r2.cloudflarestorage.com` |

A session is opened only with a pass that one of `BROKER_PASS_KEYS` signed. This prints them, where the secret file is:

```
while read -r key; do
  { printf '\060\056\002\001\000\060\005\006\003\053\145\160\004\042\004\040'; printf %s "$key" | base64 -d; } |
    openssl pkey -inform DER -pubout -outform DER | tail -c 32 | base64
done < <(grep . <pass_signing_key>)
```

**To change the pass key**, put the new one first in the API's file and leave the old one below it. The API then
vouches for the new key with the old one, and a runner that dials in keeps the new one. The broker does the same until
it starts again, so give it the new list too. Take the old key out when every runner has been online since. A runner
that missed the change says that it knows no key for passes, and is enrolled again.

## A scene of a capture plan

`asset.capture_start` opens a session that records (chapter 11 section 5.5). The API gives the broker the address of
the scene and one file for each size and language. The Operator works the scene once for each of them, in that order:

- The page of the first take is open when the session comes up. Opening the address of the scene again ends the take and
  begins the next one, in a browser that remembers nothing of any site, with the size, the scale and the language of
  that file. While nothing was done on the page yet, opening it again is the same take. A look counts as something done
  where the script has one step alone.
- A picture is the page at the end of its take. Where the script takes its last still in the middle of the scene, it is
  the page of the `look` that says `still: true`. Where none says so, it is that of the look nearest to the place of the
  still in the script, by how often the page was changed before it. With no look there is no picture.
- A video holds the steps and a second after each, and none of the time in which the Operator thinks. Where the plan
  says how long the scene is, the video is as long.
- The last take ends when the session is closed with the goal met. Any other end gives no half take, and the files that
  did not come are marked as failed.

This is in the cloud alone, and needs `ffmpeg`, which is in the image.

## The images

Built from the root of the repository. `RELEASE` is part of the image. Pass the deploy key for the private
`nimerpay-sdk` repository as a BuildKit secret (`--secret id=nimerpay,src=<file>` or
`--secret id=nimerpay,env=NIMERPAY_REPOSITORY_KEY`; see `scripts/private-packages.sh`).

```
docker build -f services/broker/Dockerfile --target broker --build-arg RELEASE=<release> \
  --secret id=nimerpay,src=<key-file> -t <name> .
docker buildx build -f services/broker/Dockerfile --target runner --build-arg RELEASE=1.4.0 \
  --secret id=nimerpay,src=<key-file> --platform linux/arm64,linux/amd64 --push -t <registry>/<name>:1.4.0 .
```

A Mac mini with Apple's own processor needs `linux/arm64`.

Both images need these options, and no other right. `infra/runner/compose.yml` is the example:

- `cap_drop: [ALL]`, `no-new-privileges`, a read-only root, and the user of the image, 10001.
- `seccomp=infra/runner/seccomp.json`: Docker's own profile, plus the seven calls that make a jail.
- `systempaths=unconfined`, because a jail gets a `/proc` of its own, and `apparmor=unconfined`, because Docker's
  AppArmor profile forbids every mount.
- `/work` and `/tmp` in memory. Cookies in clear are in `/work` and nowhere else.
- More than five minutes to stop, so that a session can end and its profile is written back.

On Ubuntu 24.04 the kernel also needs `sysctl kernel.apparmor_restrict_unprivileged_userns=0`. Debian does not. A
program that cannot make a jail says so and does not start.

## A runner on a Mac mini

You need the folder `install/` that signing a release makes (below), a Mac that stays on, and
[Lima](https://lima-vm.io) 2.2 or newer. The runner lives in a Linux machine inside the Mac, with 2 processors and
4 GB. Nothing of the Mac is visible from inside it.

**1. The Mac stays awake.** Turn FileVault on in System Settings, so that a stolen disk is of no use. Then:

```
sudo pmset -a sleep 0 disksleep 0 womp 1 autorestart 1
```

It starts again by itself after a power cut. With FileVault on, a person has to unlock it once after that.

**2. The Linux machine**, from the folder `install/`:

```
brew install lima
limactl create --name superseo mac-mini.yaml
limactl start superseo
limactl autostart enable --condition=boot superseo
```

The last command asks for your password once. From then on the machine starts with the Mac, before anyone signs in.

**3. The runner.** The two addresses are those of your platform:

```
limactl copy -r ../install superseo:/tmp/install
limactl shell superseo sudo bash /tmp/install/superseo-runner install --image-kind vm \
  --origin https://runner.<your platform> --repository <registry>/<name>
```

The address begins with `https://`: codes and pictures of pages travel on this line.

It checks the signature of the release before it fetches anything, and refuses one that does not check.

**4. Its sites.** The machine opens only what you name here. The platform cannot change this list:

```
limactl shell superseo sudo superseo-runner sites add forum.example
limactl shell superseo sudo superseo-runner sites list
```

`forum.example` includes `www.forum.example`. `*.forum.example` is everything below it. A change counts for the next
session.

**5. Enrol it.** In the app, open Accounts, add a runner and give it a name. The code it shows lasts 10 minutes and
works once:

```
limactl shell superseo sudo superseo-runner enroll
```

It asks for the code, so the code is not in the history of your shell. A few seconds later the app shows the runner
online, and accounts can be signed in on it.

On a Linux machine of your own, leave out steps 1 and 2 and the words `limactl shell superseo`. It needs Docker with
Compose, OpenSSL 3 and systemd.

### Day to day

| | |
|---|---|
| `superseo-runner status` | Its name, whether it is connected, its release, its sites, and what is wrong |
| `superseo-runner logs` | The last lines of its log. No secret and no page is in it |
| `superseo-runner stop`, `start` | `stop` waits up to five minutes for sessions |
| `superseo-runner retry` | Lets a release that did not stay be tried again, and forgets what was refused |
| `superseo-runner remove` | Deletes the runner and everything it keeps |

**Updates come by themselves.** The platform offers a newer release. The runner checks its signature and waits until
no session runs. Then the updater, which is outside the container, checks the signature again, installs the release,
and waits until it is healthy: a browser comes up in it, and it is connected. If not, the release before it runs
again, and the app shows that. A runner more than two releases behind gets no work.

**To revoke it**, use Accounts in the app. The connection ends at once, and the machine deletes its keys, sign-ins,
secrets and recordings. One that is off does that when it comes back. To use it again, enrol it again: it gets new
keys, and the accounts are signed in again.

**What it keeps** is in two Docker volumes, `superseo-runner_keys` and `superseo-runner_data`. The profiles are
encrypted, and the vault holds sealed boxes. The keys to both are in the first volume. Recordings lie as they are,
for 30 days at the most: FileVault is what protects them. If you back this machine up, encrypt the backup.

### When something is wrong

| `status` or the log says | Do this |
|---|---|
| Not enrolled | Make a code on Accounts and run `enroll` |
| Another machine has these keys | Two copies of one machine run. Remove one, and enrol it anew |
| The platform does not know this machine | `remove`, install and enrol |
| This machine was asleep | Step 1. In the app: `asleep_minutes_24h` |
| A session cannot be kept apart | The options above, or the note on Ubuntu |
| No known key vouches for the keys for passes | The pass key was changed while this machine was off. `remove`, install and enrol |
| The keys are not those that were enrolled | The file of keys was put back from a copy. `remove`, install and enrol |
| A link does not lead to the file store | The platform keeps its files elsewhere: `RUNNER_FILES_HOST` in the file `.env` of the runner's folder |
| This release is not started | Its files were changed or do not belong together. `remove`, and install again |
| Connected: no, and nothing else | The internet, or port 443 outbound |

## Signing a release

On the owner's own machine, with OpenSSL 3 or later. The secret key never goes to a server or into the build.

```
infra/runner/sign.sh new-key 2027-1                          once. Commit infra/runner/keys/2027-1.pem
infra/runner/sign.sh sign 1.4.0 <commit> <registry>/<name>:1.4.0
docker compose run --rm ops call release.runner_publish --file publish.json --confirm
```

Build the image after the public key was committed: the image brings the keys that the next release is checked with.
For the very first release add `--new-key 2027-1` to `sign`, so that the platform learns the key too.

**To change the key**, make the next one with the old one: `sign.sh new-key 2028-1 --signed-by 2027-1`. Publish one
release that is still signed with the old key, whose image has both public keys. When every runner has it, sign with
the new one: `SUPERSEO_RELEASE_KEY=2028-1 sign.sh sign ... --new-key 2028-1`.

## Tests

```
pnpm --filter @superseo/broker test               with a real browser, on pages of this machine
pnpm --filter @superseo/broker test:images        builds both images and runs them in Docker
bash scripts/broker-tests.sh [<words>]            the first of them in a Linux container, for a Mac
```

A session needs the namespaces of Linux and an X server. So on macOS the tests that start a browser are skipped, and
`scripts/broker-tests.sh` runs all of them in the stage `machine` of our own images, with PostgreSQL and Redis beside it.

`test:images` needs Docker on a Linux machine, and removes its containers, networks and images. Pass
`NIMERPAY_REPOSITORY_KEY` or `NIMERPAY_REPOSITORY_KEY_FILE` for the private `nimerpay-sdk` build secret.
`BUILD_CA=<file>` names the certificate of a proxy that the builder is behind.
