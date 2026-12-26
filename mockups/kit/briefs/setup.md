# Group `setup`: connections, accounts, the browser, settings

Folder `mockups/screens/setup/`. Page `setup`, row `Connections and accounts`, shell `app`.

| name | title | order | nav | mode | crumbs |
|---|---|---|---|---|---|
| Connections | Connections | 1 | connections | | Codonic / Connections |
| Accounts | Accounts and browser | 2 | accounts | | Codonic / Accounts and browser |
| BrowserSession | A browser session, handed to you | 3 | accounts | | Codonic / Accounts and browser / Session |
| Settings | Settings | 4 | settings | | Codonic / Settings |
| Data | Data | 5 | settings | power | Codonic / Settings / Data |
| Notifications | Notifications | 6 | settings | | Codonic / Settings / Notifications |

Read `docs/design/04-connections-and-browser.md` whole and
`docs/brainstorm/08-browser-control.md`.

## Connections
Every provider, grouped: product sources (GitHub, the site), numbers (Search Console, Bing
Webmaster, App Store Connect, Play Console, GitHub traffic, Chrome Web Store), networks
(LinkedIn, Bluesky, Mastodon, YouTube, X with its paid reads and their budget, dev.to), mail
(Gmail). For each: health, the access it holds, what it is used for, the last sync. One that
lost its health and must be reconnected. One not connected. Say that credentials are
write-only and out of any agent's reach.

## Accounts
The accounts the organization posts from (generic handles), each with its age, its standing,
the share of its activity that is promotion, and the pacing used. The browser sessions
(running, paused for a hand-off, finished), with their recordings. The runner: "Mac mini,
office", online, its version, and the rule that a signed-in profile lives on one runner and
one session uses an account at a time.

## BrowserSession
The live view of a session that stopped for a hand-off. A large `.placeholder` stands for the
browser, with a plain sketch of a sign-in page asking for a code. The state, stated loudly:
paused, needs you, the Operator never reads codes. Take over (main), Hand back, Stop the
session. Whose hands are on the keyboard now. The log of what the Operator did, step by step.
The sites it is allowed to touch. The recording as a timeline. The task this session serves.

## Settings
Members and roles as a table, with invite. What each role may do. Who may approve a release
(any member, or narrowed). How much agents show in the page (off, result, checkpoints, steps).
How much of the platform's own material the organization sees. Languages: English, and adding
a locale. Billing: Internal.

## Data
A read-only query box with a result table. Exports. Webhooks (address, events, last
delivery). Trace export. How long things are kept.

## Notifications
What tells the person what: the events (an approval waits, a hand-off waits, a lead replied, a
task is due, a mailbox paused itself, a connection lost its health) against the channels
(push, email, in the app), with switches. The recent notifications. The note that an approval
can be given from a notification after the phone's own unlock, and shows the exact payload
first.
