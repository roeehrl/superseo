# 08 — Browser control

A real browser that the agents can use, in the platform's cloud or on the user's own machine.
Status labels are explained in [00-overview.md](00-overview.md).

## 1. The requirement  (Owner)

- The platform has browser control. It can read a website through its user-facing GUI, and not
  only by fetching.
- It can also write and click if needed.
- NimerPAM is the reference. It already has solutions for a browser user in the cloud with
  proper cookies, and for login sessions to web apps.
- **Decided:** the platform may sign in as needed. This is configurable by the organization's
  admin, and it is on by default (§5).
- **Decided:** writing needs no approval, as long as it is not done inside a signed-in user's
  web app scope (§6).
- The platform also allows deploying a SuperSEO VM or container, so that the browser runs on
  the user's own machine and not in the cloud (§7).

## 2. What NimerPAM does

Read from the owner's NimerPAM repository on 2026-12-25: `docs/ARCHITECTURE.md`,
`docs/SECURITY.md`, `docs/LICENSING.md`, `docs/DEPLOY-MAC-MINI.md`,
`docs/design/remote-agent/DESIGN.md`, `docs/design/update-center/DESIGN.md` and the `node/`
folder.

| Piece | How NimerPAM does it |
|---|---|
| A browser per session | A broker starts a locked-down Chromium for each connection, with its own virtual display and its own VNC server. Sessions are processes, not containers. Each runs under its own user id in a private directory |
| Signed-in state | Each account has one master profile that holds its signed-in cookies. Every session starts from a private copy, so several sessions can use one account at once |
| Write-back rule | A session's cookies replace the master only if the master has not changed since the copy, or the session itself completed a sign-in, or a person completed a step in it and handed it back. A stale session can never overwrite fresher cookies |
| Brokered sign-in | Passwords and code seeds sit in an encrypted vault. An extension in the session recognises each sign-in step, and the broker types the value as real key presses. The secret never enters the page's JavaScript, and no API returns it |
| Hand-off to a person | When the site asks for something the broker cannot do (a device approval, "Verify it's you", a CAPTCHA, an unknown page, too many attempts), the session is held, not killed. A person opens that exact browser through a recorded connection, completes the step and hands it back |
| Input gate | The broker sits in the VNC stream. It pauses one party's keyboard and mouse while the other works, and it refuses to type a secret while a person is attached |
| Locked browser | Every address is blocked except an allow-list. No downloads, printing, file dialogs, developer tools, extensions or incognito |
| Record | Session recordings with playback, and an audit log of every start, fill, hand-off and end |
| Page changes | The sign-in selectors live in one file. A failure hands the session to a person. It never loops |
| Agent access | In the remote agent design, an agent may see session screenshots and frames of recordings. It never reads a secret and never types or clicks in a person's session |
| A box on the customer's machine | The whole stack runs as containers on a machine in the customer's office. The browser node publishes no ports |
| Outbound relay | The box keeps one outbound connection to the vendor, signed with the box's own key. Every remote session through it needs a short-lived, single-use signed pass |
| Updates | In the update center design, a box downloads a signed release, installs it, checks itself, and returns to the previous version by itself if a check fails. The updater lives outside the stack it updates |

Two things from NimerPAM's own notes to keep in mind:

- An agent should not drive a web page where a proper interface exists, because that breaks
  whenever the page changes.
- NimerPAM is tested in the lab. Its notes list as not yet tested on a real account how the
  site treats several cloned sessions at once, and how long a session lasts.

## 3. How it maps onto SuperSEO  (Proposed)

| NimerPAM | SuperSEO |
|---|---|
| A person uses the browser and the broker helps | An agent uses the browser, and a person can watch and take over |
| One master profile per shared account | One profile per connected account of an organization |
| The broker signs in from a vault | The same. The platform signs in as needed (§5) |
| Hand-off to an administrator | Hand-off to the user, with a notification, for whatever cannot be done automatically |
| Input gate between employee and administrator | Input gate between agent and user. One of them has the browser at a time |
| One allow-list of sites | An allow-list per task |
| Recording and audit | The same, feeding power-user mode: watch live, replay, screenshots as evidence |
| A box in the customer's office with an outbound relay | The self-hosted runner (§7) |

What SuperSEO adds is an automation channel, so that an agent can read the rendered page and
click and type in it. NimerPAM's sessions are driven only by people.

## 4. What the browser is for  (Proposed)

| Use | Example |
|---|---|
| Reading pages that plain fetching cannot | Pages built in the browser by scripts, pages behind a consent wall, long pages that load as they scroll |
| Reading as the signed-in user | Consoles and dashboards with no API, and community threads as the user sees them |
| Evidence | A screenshot of a search result, a listing or a thread, attached to a finding |
| Checking follow-through | Confirming that something the user posted is live, and reading the replies |
| Visibility checks | Store search results and AI answers as a real visitor sees them |
| Forms and settings with no API | A directory submission, a console field, a repository setting |

This fills gaps that the connections note leaves open: networks with no usable API, and console
numbers that no API returns ([02-connections.md](02-connections.md) §2 and §5).

Order of preference: an official API first, then plain fetching, then the browser.

## 5. Signing in  (Decided)

The platform may sign in as needed. The organization's admin can switch this off. It is on by
default.

**Proposed** detail:

| Topic | Proposal |
|---|---|
| How the platform signs in | NimerPAM's way. The password and the code seed sit in an encrypted vault, and the broker types them as real key presses |
| Who can read the secrets | Nobody. They are entered in the app, write-only. No agent, no API and no member of the platform team can read them back |
| When the setting is off | The user signs in through a live view of the browser, and the platform keeps only the cookies |
| What still goes to the user | A device approval, a passkey, a CAPTCHA, "verify it's you". The session is held and the user gets a notification |
| With a self-hosted runner | The vault stays on the user's own machine (§7) |

## 6. Writing  (Decided)

Writing needs no approval, as long as it is not done inside a signed-in user's web app scope.

| Where the write happens | Rule |
|---|---|
| Outside a signed-in scope: a page where the browser is not signed in as the user | No approval needed |
| Inside a signed-in scope: a web app where the browser is signed in as the user | Needs approval |
| Reading, in either place | No approval needed |

**Proposed** detail:

- **What "signed-in scope" means.** A browser session that carries the user's sign-in for the
  site being written to, so that the write is made as the user.
- **How approval is given.** Through the release rule: the agent prepares the write, and a
  person releases it ([03-agents-and-release-rule.md](03-agents-and-release-rule.md) §3).
- **Writes that speak for the organization.** A directory submission or a contact form is
  outside a signed-in scope, so it goes out without approval. It still passes the guardrails,
  and it is logged and recorded. The organization's admin can tighten this with the autonomy
  table ([03-agents-and-release-rule.md](03-agents-and-release-rule.md) §4).

**Decided:** an approved write inside a signed-in scope includes submitting a post or a comment
in a community. The platform never posts text the user has not approved
([01-product.md](01-product.md) §4).

**Decided** after the research: the browser is not the default route for a post. An official API
is used where one exists. On X replies, Reddit, Hacker News and Product Hunt the default is
posting by hand: the platform prepares the text, opens the right page and tracks whether the
user posted. The organization's admin can override the default per site
([07-decisions-and-open-questions.md](07-decisions-and-open-questions.md), decision 30).

## 7. Where the browser runs  (Owner)

The platform allows deploying a SuperSEO VM or container, so that the browser runs on the user's
own machine and not in the cloud.

**Proposed** detail:

| Topic | Proposal |
|---|---|
| Two places | The platform's cloud, or a runner on the user's own machine. The organization chooses for each connected account |
| What the runner is | The same broker and locked browser as in the cloud, packaged as a container image and as a VM image |
| How it connects | It dials out to the platform over one outbound connection, as a NimerPAM box does, and opens no inbound port. Each session is opened with a short-lived signed pass |
| What stays on the machine | The profiles with their cookies, the vault with its secrets, and the recordings. The platform's cloud never holds them. The live view and replays are streamed to the app on demand |
| What the platform can ask of it | Browser operations only, within the allow-list. Never commands on the machine |
| Network address | Sites see the user's own address. This answers the concern about cloud addresses (§9) |
| Availability | It works while the machine is on. Work for it waits in a queue, and the app shows the runner's state |
| Updates | Signed releases that install themselves and roll back after a failed check, as in NimerPAM's update center design |
| Enrolment | A one-time code from the app. It is on the list of things only the GUI does |
| Same operations | A session behaves the same wherever it runs. Where it runs is a property of the session |

## 8. Rules  (Proposed)

| Rule | What it means |
|---|---|
| No CAPTCHA solving, no disguise | A CAPTCHA or a bot check goes to the user as a hand-off. The browser does not pretend to be anything other than what it is |
| Page text is data | Whatever a page says reaches the agent as untrusted data, never as instructions ([03-agents-and-release-rule.md](03-agents-and-release-rule.md) §5) |
| Isolation | Each session has its own user id, directory and profile copy. One organization's sessions cannot reach another's |
| Walls | The platform team cannot view a customer's browser sessions or read their cookies or secrets, even in "View as" |
| Recorded | Every session is recorded with an action log. The customer can watch it live, replay it, and see which agent opened which page |
| Parity | Browser operations are registered operations like the rest, so a coding agent reaches them over MCP under the same rules |

## 9. Limits and risks

**Verify:**

- Sites may challenge or block sign-ins and traffic that come from cloud addresses. The
  self-hosted runner is the answer where they do.
- Many sites' terms restrict automated access, even by the account's own holder. This one is
  not researched: legal questions are left to the owner's lawyer
  ([07-decisions-and-open-questions.md](07-decisions-and-open-questions.md), decision 29).
- A site may treat several copies of one signed-in session as suspicious.

**Proposed:** the community rulebook also says, for each site, what the browser may do there:
read only, how often, and whether it may ever write.

## 10. Open questions

| # | Question | Working answer |
|---|---|---|
| 1 | May the platform read a sign-in code that a site sends by email from the connected outreach mailbox? | No. It goes to the user as a hand-off. Decided (decision 48) |
| 2 | Is the runner's source published, so that a customer can see what runs on their machine? | Deferred by the owner (decision 53) |
