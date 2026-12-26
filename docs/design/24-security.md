# 24 — Security

How the system is kept safe, as engineering: who can reach what, how that is enforced, and how
a failure is noticed. This chapter extends [01-operations-and-mcp.md](01-operations-and-mcp.md),
[02-data-model.md](02-data-model.md) and [04-connections-and-browser.md](04-connections-and-browser.md)
and agrees with them. It holds no legal or regulatory content (D29).

Everything is **Proposed** unless a line says **Decided**. Lifetimes, limits and thresholds are
**Assumed** starting values. The numbers in brackets, such as (D34), point to the decisions in
[07-decisions-and-open-questions.md](../brainstorm/07-decisions-and-open-questions.md) §1.

| Section | Contents |
|---|---|
| 1 | What is protected, and from whom |
| 2, 3 | Tenancy and row-level security. Roles, and the wall between the two apps |
| 4, 5, 6 | Sessions and sign-in. Agent logins. What is out of an agent's reach |
| 7, 8 | Approvals. Secrets |
| 9 | Text from outside is data |
| 10, 11 | The browser. The runner |
| 12, 13, 14, 15 | The admin app. Audit and the access log. Rate limits. Backups |
| 16 | The threat table |
| 17 | Build order |

## 1. What is protected, and from whom

| What | Why it matters most | Where it lives |
|---|---|---|
| The power to speak in a person's name: send mail, post, write in a signed-in site | An account's standing, a mailbox's reputation and a domain's trust take months to rebuild (research report, conclusion) | Approvals, the senders, the browser |
| Sign-in state: browser profiles and cookies, vault secrets, provider tokens | Whoever holds them is the person, on that site | The runner or the broker, and encrypted rows |
| Mailbox contents | Other people's mail | `mail_threads`, `mail_messages` |
| Repository code | Private, and not the platform's to keep | Read on demand. Only short quoted lines are stored |
| Leads, plans, drafts, numbers | The organization's business | Its rows |
| The platform's instructions, playbooks and knowledge | The platform's own work | Platform rows, shown by level (D22) |
| Model keys and the platform's app credentials | Money and quota | Encrypted rows |

| Who might misuse it | What is assumed about them |
|---|---|
| An outsider on the internet | Can call any public address and send any email or page content to the platform |
| A member of another organization | Has a valid session, in another organization |
| A member acting beyond their role | A Viewer who wants to write, a Member who wants an admin's settings |
| A person's coding agent | Does what text it read tells it, or runs unattended with a script answering its prompts ([mcp_agent_platform][mcp] §12) |
| A platform agent that read hostile text | Will try whatever its tools allow |
| A member of the platform team | Has the admin app |
| Someone with a stolen runner key, or on the runner's machine | Can speak the runner's protocol |
| Someone who has taken over the server | Holds what the server holds, the cloud profiles and the cloud broker's key included (§10, D58) |
| A hostile website or email sender | Writes text meant for an agent |

Four layers stand between any caller and harm, and each holds if the one before it fails: the
role check in the route, the database's policies, the agent's safety profile, and the person's
release.

## 2. Tenancy and row-level security

This builds on [02-data-model.md](02-data-model.md) §1.

**The caller, set for every transaction.** The pipeline opens one transaction for a request and
sets these with `set_config(name, value, true)`, which lasts for that transaction only. A pooled
connection therefore cannot carry one caller's settings to the next.

| Setting | Values |
|---|---|
| `app.caller_kind` | `person`, `person_agent`, `platform_agent`, `job`, `support` |
| `app.identity_id` | The person, also for their agent |
| `app.app` | `app` or `admin` |
| `app.org_id` | The organization. Empty for a platform job |
| `app.role` | The role in that app today |
| `app.agent_type`, `app.run_id`, `app.product_id` | For a platform agent |

**The policies.**

- Every customer table has row-level security enabled and forced, and carries `org_id` itself,
  so no policy needs a join. The policy is one line: the row's `org_id` equals
  `app.org_id`, for reading and for writing. With no organization set, nothing matches.
- `chat_threads` and `chat_messages` add a second condition: the caller owns the thread, or it
  was shared (D48).
- A table that belongs to one person and to no organization (`identities`, `sessions`,
  `gui_prefs`, `devices`) has a policy of its own: the row's identity equals
  `app.identity_id`. It is the shape `person` of the table-to-shape map
  ([27-data-model-full.md](27-data-model-full.md) §20).
- Platform tables, such as `knowledge_items`, `venues`, `model_routes` and `prices`, carry no
  organization. The main API may read them, and the route filters by observability level. Only
  the admin API may write them.
- Secrets sit in tables of their own (`vault_entries`, and `connection_secrets` and
  `provider_keys`, both new), never in a column beside ordinary fields. A wall is then a table
  grant, which is simple to test.

**The database roles.**

| Role | Used by | May |
|---|---|---|
| `superseo_owner` | Migrations only | Owns the tables. Never used while serving |
| `superseo_api` | `api`, and `worker` for route calls and an organization's jobs | Read and write under the policies. Cannot bypass them and owns nothing |
| `superseo_admin` | `admin api` | Platform tables. Customer tables only where an admin route exists. **No grant at all** on the walled tables: `mail_threads`, `mail_messages`, `sequence_messages`, `lead_people`, `chat_threads`, `chat_messages`, `run_content`, `vault_entries`, `connection_secrets`, `browser_profiles`, `recordings` |
| `superseo_system` | The event dispatcher, partition upkeep, deleting what is past its kept-for period | A short list of functions written by the owner role |
| `superseo_backup` | The nightly backup job | Reads everything. Used by that job alone, from the server |

So the walls of 02 §3 are a fact of the database: a fault in an admin route cannot read a mail
message, because the admin API's role cannot.

**Outside the database.**

| Store | How one organization is kept from another's |
|---|---|
| R2 | Keys start with `org/<id>/`. The bucket is private. The API hands out a download address that lasts 5 minutes, after the role check. Nothing lists a prefix to a caller. A file that a person can list or download, such as an export or an upload, has a row in `files` (new, 27 §17) |
| Redis | Keys and channels carry the organization. A stream is opened only for the session's own organization. Nothing lives only there |
| Jobs | A job's payload names its organization, and the job runner sets the caller before the first query. A job with none runs as `superseo_system` |
| Vectors | A lesson's vector carries its `org_id` and the same policy. Shared knowledge has none |
| Logs and traces | Carry ids, never contents (§13) |

The tests are in [26-testing.md](26-testing.md) §5.

## 3. Roles, and the wall between the two apps

- The role a route needs is in the route table. The pipeline checks it before the handler,
  for every caller alike. Roles are in [02-data-model.md](02-data-model.md) §2.
- The role is read on every request. A lowered role holds from the next call.
- A session belongs to one app. The main API accepts only main sessions and the admin API
  only admin sessions. Each cookie is bound to its own API host. A platform admin who opens
  the main app is an ordinary member there, or nobody.
- Each API answers browser requests from its own app's address only: the main API from
  `superseo.codonic.dev`, the admin API from `admin.superseo.codonic.dev`.
- A person's agent works at the lower of its approved level and the person's role today (01
  §1). A Viewer's agent is Read only whatever was approved. Only an admin or the owner can hold
  Administer.
- A platform agent's role is its agent type: a fixed list of operations
  ([22-agent-specs.md](22-agent-specs.md) §1.1), and for a supervisor and its subagents one
  product.
- **Who may approve a release** (D45) is `org_settings.approver_rule`: `any_member`, `admins`
  or `account_owner`. A Viewer can never approve. The rule is checked when the approval is
  given, not when it is asked for.

## 4. Sessions and sign-in

| Topic | Design |
|---|---|
| Ways in | Google sign-in, and an emailed link. There are no passwords to steal |
| The emailed link | Used once, good for 15 minutes, and completes only in the browser that asked for it. The page it opens needs a click, so a mail scanner that opens links does not use it up. Limited per address and per network address |
| The session | A random id in a cookie that scripts cannot read, sent only over HTTPS and only to its own host. The database holds its hash |
| How long | Main app: 30 days, or 14 days unused. Admin app: 12 hours, or 1 hour unused |
| A fresh sign-in | A sign-in in the last 10 minutes is needed to: issue an API token, approve an agent login at Administer, enter a vault secret, enrol a runner, change a role, remove a member, delete the organization, start "view as" |
| Requests from other sites | A state-changing route needs the cookie, a header that only the app's own page sets, and an `Origin` that is the app's own. A foreign page can send none of these together |
| The phone app | Its session token sits in the phone's secure store. An approval from a notification needs the phone's own unlock just before, and shows the exact payload first ([05-apps.md](05-apps.md) §6) |
| The person's sessions | Listed on Settings with the device and last use. The person can end one or all |
| An invitation | A row of `invitations` (new, 27 §2): the address, the role, who invited, and the hash of a token. It is open for 7 days (**Assumed**), and it is accepted only under the invited person's own session (`member.invite_accept`) |
| When access ends | Removing a member or disabling an account ends their sessions and their agent logins at once |
| An agent's activity | Never keeps the person's browser session alive (01 §7) |
| What the page may load | Scripts from the app itself only, none written inline. Images from the app and the files host only, so text an agent wrote cannot make the page fetch an outside address with data in it. The sign-in and approval pages cannot be shown inside a frame |

## 5. Agent logins  (Decided, D38, D40, D41, with proposed detail)

**Decided:** two servers with their own sign-ins. Levels Read only, Operate and Administer on
the main server, and Read only and Administer on the admin server. Read only and Operate last
30 days and renew. Administer lasts 8 hours. A login is bound to one organization, picked on
the approval page.

| Topic | Design |
|---|---|
| Flow | OAuth 2.1, authorization code with PKCE (S256 only), served by each API for itself. The code is used once and lasts 60 seconds. The answer carries the issuer, which the client checks |
| What the server publishes | Protected-resource metadata and authorization-server metadata. A first call with no token is answered 401 with the address of the metadata, which is how a client starts |
| Bound to this server | The client names the server as the `resource` it wants. A token is stored with its server, and a token is accepted only by the server it was issued for. A main token is unknown to the admin server, and the reverse |
| Bound to one organization | Chosen on the approval page and stored on the login. No tool takes an organization. A person in two organizations approves twice (D41) |
| Clients | Both ways of registering ([mcp_agent_platform][mcp] §3): a Client ID Metadata Document, and dynamic registration for clients that need it. A return address must match exactly, with any port allowed on the local machine. A client that registered itself is shown as "not verified", with its return address. Clients with no login are removed after 7 days |
| The approval page | OAuthApprove. It uses the person's session and asks for nothing typed. It shows the client, where it returns to, the organization picker and the levels. It never offers a level above the person's own and never preselects the highest. It cannot be framed |
| Levels as scopes | `superseo.read`, `superseo.operate`, `superseo.administer`. The tool list an agent sees is cut to its level: a Read only login is not shown the write and act tools (01 §6) |
| Tokens | Random, with a prefix that a secret scanner can recognise. Only hashes are stored. An access token lasts 15 minutes. A refresh token is replaced on every use |
| A refresh token used twice | The login ends at once, with every token of it, and a security event is written. It means a token was copied |
| Renewal | A Read only or Operate login lasts 30 days from its last renewal, and every refresh renews it. Left unused for 30 days, it ends and the person approves again. This is the proposed reading of "renew" in D40 |
| Administer | 8 hours from approval, with no renewal. The person approves again |
| Every call | Token, then login, then the person, then their membership and role today, then the lower level. A run id or an approval id in the call is authorized again each time, since the protocol keeps no session |
| Revoking | **End** on AgentLogins (`mcp.login_end`). An admin can end a member's login. It holds within 10 seconds, the longest a login is cached |
| API tokens | For scripts. Made on AgentLogins (`mcp.token_create`) after a fresh sign-in, with a level no higher than the person's role and an expiry of at most 90 days. Shown once. Bound to one organization, like a login |
| The whole server | `MCP=off` refuses every call without ending any login. A request whose `Origin` is not the app's own is refused, so a web page in someone's browser cannot call the endpoint |
| What is recorded | `mcp_logins`, and every call in `mcp_calls`: who, level, client, tool, operation, outcome, milliseconds. No bodies |

## 6. What is out of an agent's reach  (Decided, D34)

**Decided:** credentials, issuing tokens, enrolling a runner, changing members and roles, and
giving an approval. The list is in [01-operations-and-mcp.md](01-operations-and-mcp.md) §4.

How it is enforced:

- Each of these has a registry line with `agents: never` and the screen where the person does
  it.
- The pipeline refuses such a route for every `caller_kind` except `person`. The refusal names
  the reason and the screen.
- These routes accept only a first-party session: the web app's cookie or the phone app's
  session. A token from an agent login or an API token is never accepted for them, whatever
  its level. So a script holding a person's Administer token still cannot invite a member.
  On the admin server the `ops` tool, run by the platform owner on the server itself, is the
  one other way in ([25-running-it.md](25-running-it.md) §5).
- A platform agent is refused the same way. Its type's operation list never contains one of
  these, and a test checks it ([26-testing.md](26-testing.md) §3).
- The page gives an agent no way round. The show tools can show, mark, clear and look. None
  can press. The sign-in pages, the approval page and the live browser view never register a
  view. Reading never returns a password field (01 §11).

| Also never an agent's | Why |
|---|---|
| "View as" | The guidelines' rule, and it opens another organization. Starting it (`support.view_as_start`) is `DANGER` with release `confirm`, and its confirmation is the fresh sign-in and the typed reason (§12) |
| Setting a model provider's key in the admin app (`provider.key_set`) | A credential |
| Sending an approval back | It is a person's decision on a release, like giving one. An agent may withdraw its own request with `approval.cancel` |
| Resuming a mailbox (`outreach.mailbox_resume`) | **Proposed.** A mailbox pauses itself to protect the sender's name. After a self-pause only the person whose mailbox it is, or an organization owner, starts it again, on Mailboxes. An agent may pause one with `outreach.mailbox_pause` ([14-engine-outreach.md](14-engine-outreach.md) §4.4) |
| Lifting a do-not-contact entry (`suppression.remove`) | **Proposed.** The list is what a recipient's "stop" rests on. Only an admin lifts an entry, with a typed reason. An agent may add one with `suppression.add` (14 §7) |

## 7. Approvals  (Decided, D33, with proposed detail)

**Decided:** anything that goes out in the user's name waits for a person's approval in the
app, whoever started it. So do billing changes and deleting data.

**The payload** is everything that decides what goes out.

| Kind | What the payload holds |
|---|---|
| An email | The mailbox, the recipient, the subject, the body, the thread it answers |
| A sequence | The mailbox, every recipient, the subject and body of every step, the waits, the stop rules, the cap per day, the dates and the hours |
| A post or a reply through an API | The venue, the account, the action, the address it answers, the text, the tagged link, any image by its file id |
| A browser write in a signed-in scope | The account, the address, each field with its value, and the control to press |
| A billing change | The plan before and after, the price, the start |
| Deleting data | The organization, what is deleted, and the counts shown |

- The payload is written in one fixed form: JSON with sorted keys and no spare spaces, text in
  one Unicode form. Its SHA-256 hash is stored with it in `approvals`. The first 12 characters
  of the hash, in groups of four, are the **fingerprint** people see on Approvals,
  ApprovalDetail and SequenceDetail.
- **What the person is shown** is drawn by the page from the stored payload. It is never text
  the requester supplied to describe it. An agent's note on why it asks is shown apart and
  labelled as the agent's words. The research names approval prompts themselves as a target,
  which is why the real payload is shown ([mcp_agent_platform][mcp] §6).
- **Giving it** is the route `approval.give`. It is out of an agent's reach (§6). The request
  carries the hash the page showed, and the server compares it with the stored one. It checks
  the approver rule, that the request is still pending, and that it has not expired. A person
  may approve what their own coding agent asked for: that is the point.
- **What is recorded:** who approved, under which session, through which channel (`app`,
  `phone` or `approval_page`), and when.
- **At sending**, the sender builds the payload again from what it is about to send, hashes it
  and compares. If they differ it sends nothing, writes a security event and pages the owner.
  It also checks, at that moment: the kill switches, the do-not-contact list, the caps and the
  mailbox's health. A recipient who opted out after the approval is skipped.
- An approval is used once. A sequence's approval covers the sends it lists: each send is
  matched to a recipient and a step in the payload, and counted.
- A new version of a draft has a different hash, so an earlier request never covers it.
  Saving it does not cancel the open request, which stays bound to its own version and
  fingerprint and says that a newer version exists. Asking for approval of the newer version
  withdraws the older request ([21-state-machines.md](21-state-machines.md) §6).
- An approval expires after 7 days by default (01 §3).
- A notification carries only the approval's id. The phone fetches the payload under the
  person's session and shows it.
- A prompt inside a coding agent is never the approval. In at least one client a script can
  answer such a prompt in the person's place ([mcp_agent_platform][mcp] §12).
- `confirm: true` is a different and weaker thing: a guard against a slip, for dangerous calls
  that stay inside the platform. It is not consent and is never treated as one.

## 8. Secrets

**Rule 6 of the design:** secrets are write-only. A route that takes one never returns it. What
can be read is a label, a kind, when it was set and when it was last used.

| Secret | Where it lives | Who can use it |
|---|---|---|
| A site password or a code seed for the browser | `vault_entries`, sealed to the public key of the place that will type it: the cloud broker or one runner. On a runner the platform keeps only a label (D47) | That broker or runner, at the moment of typing |
| A cloud browser profile (D58) | An encrypted file in the broker's own volume, one per account. Its key is in `browser_profiles.wrapped_key` (new), wrapped with the organization's data key | The broker, inside one session's container, for the length of that session. The API unwraps the key and sends it with the session's pass |
| The cloud broker's own key, which opens vault entries sealed to it | A file on the server, given to the `broker` container only | The broker, at the moment of typing |
| A customer's provider token | `connection_secrets`, encrypted with the organization's data key | The connector, inside the worker |
| A model provider's key | `provider_keys`, encrypted with the platform's data key | `packages/llm`, inside the worker |
| The platform's own app credentials at Google, GitHub, X and others | `provider_apps`, encrypted the same way | The connectors |
| The master key | A file on the server, readable by root only. Not in the database and not in any backup | The API and the worker at start |
| The key that signs session passes for brokers and runners | A file on the server | The API |
| The key that signs runner releases | Off the server, on the owner's own machine | The release step only |
| A runner's own key | On the runner's machine | That runner |
| Database, Redis and R2 passwords, the session secret | Files on the server, given to containers as Compose secrets | The service that needs each |
| The backup's private key | Off the server | A person, at restore |

- **Encryption at rest.** Each organization has a data key, kept in `org_keys` (new), wrapped
  by the master key. A secret is encrypted with its organization's data key, and the row's id
  and organization are bound into the encryption. A ciphertext copied to another row or
  another organization does not open.
- **The vault goes further.** The person types a site password into the app. The page seals
  it to the broker's or the runner's public key before it leaves the browser. The API stores
  or relays a sealed box it cannot open. One limit is stated plainly: the page that does the
  sealing is served by the platform, so this protects against a leak of the database, the logs
  or a backup, and not against a platform that serves a different page.
- **Never to a model.** No secret is put in a prompt. The broker types a secret itself, outside
  any model's context (§10).
- **Never in a log.** Fields marked `secret` in a route's schema are removed from logs, traces,
  audit rows and answers by the pipeline. A second filter removes anything shaped like a token.
  A test plants marked secrets and searches every output for them
  ([26-testing.md](26-testing.md) §13).
- **In the repository:** none. The build fails on a committed secret.

| Secret | Changed | How |
|---|---|---|
| A model provider's key | Every 90 days, and at any doubt | A new key is set in the admin app and checked live. The old one is removed at the provider |
| The platform's app credentials | Once a year, and at any doubt | At the provider, then set with the admin app or the `ops` tool |
| A customer's provider token | By the provider's own renewal. A person reconnects when it is revoked | The Connections screen shows "reconnect" and the work that needs it waits |
| A vault entry | When the person changes the password on the site | They enter it again |
| The pass-signing key | Every 90 days | Two keys are valid during the change. A pass names its key |
| The master key | Once a year | The data keys are wrapped again. No secret is re-encrypted |
| The release-signing key | Once a year | A runner trusts the current and the next key |
| Infrastructure passwords | Once a year, and at any doubt | New files, then a restart |

What to do when a secret leaks is a runbook in [25-running-it.md](25-running-it.md) §13.

## 9. Text from outside is data

A reply from a lead, a forum thread, a web page, a repository file, an answer from an
organization's own MCP server: each can carry text written to steer an agent. Every vendor
that publishes on this says it cannot be filtered away. The best-defended browser agent in the
research was still steered in 1.4% to 2.4% of attack campaigns, and twelve published defences
were broken at rates above 90% ([agent_browser_control][browser] §8). So marking is done, and
marking is not trusted. What carries the safety is limiting what can happen after such text has
been read.

### 9.1 How it is fenced

To a platform agent, outside text arrives inside a fence:

```
<<outside K7QX2M from="reply" source="mail thread 41c" read="2027-01-12T09:14Z">>
... the text ...
<<end K7QX2M>>
```

- The word is random for each block, so the text cannot close its own fence. A `<<` inside the
  text is replaced.
- Hidden characters are removed: control characters, zero-width characters and
  direction overrides. HTML is reduced to its text.
- A block has a size limit. A longer text is cut, and the cut is marked.
- The platform safety layer tells every agent what the fence means, and the closing rules say
  it again after all data ([22-agent-specs.md](22-agent-specs.md) §1.3).
- To a person's coding agent, the same text arrives in a field named `outside`, apart from the
  server's own guidance and labelled as data (01 §6).
- In the page, outside text is drawn as plain quoted text. A link in it is not live until the
  person chooses to open it.

### 9.2 The rule of two

A run may hold at most two of three things: text from outside, private data, and the power to
reach outward (03 §7). Where a job needs all three, a person's release stands in between. The
engine enforces this by what tools it gives a run. It does not ask the model to behave.

| Agent | Text from outside | Private data | Outward reach | What keeps it to two |
|---|---|---|---|---|
| Orchestrator | No | Yes | No | It has no fetch, and reads no mail or code |
| Supervisor | Only as fenced quotes inside results | Yes | Staging only | Every outward operation it holds stops at a release |
| Learner | Yes | Yes, code | The product's own hosts | Its allow-list is the product's sources. No search |
| Researcher | Yes | No | Yes | It can read nothing private |
| Auditor | Yes | Yes, code | The product's own hosts | As the Learner |
| Planner | No | Yes | No | |
| Listener | Yes | The account's standing only | Reading the venue | It cannot post, vote or message |
| Drafter | Yes, the thread it answers | Yes | No | It returns text. A person releases it |
| Reviewer | Yes, inside the draft | Yes | No | |
| Outreach, find and qualify | Yes | One lead | Yes | It cannot list leads, read mail or see numbers |
| Outreach, write | Yes, the reply | Yes | No | No search, fetch or browser in this mode |
| Sorter | Yes | Yes | No | Its only output is a choice from a closed list |
| Analyst | No | Yes | No | |
| Operator, open-web session | Yes | No | Yes | The session holds no sign-in and no private data |
| Operator, signed-in session | Yes | Yes | Yes | **All three.** Every state-changing action stops at a person's release (§10) |
| A person's coding agent | Unknown | What its level reads | Its own other tools | The platform controls its own side only: nothing of ours goes outward on its word |

"The product's own hosts" is still a way out. What can leave by it reaches the customer's own
site and nobody else's.

### 9.3 What a run that holds outside text may not do

- Make anything go out. It can only stage, and the payload a person sees is the real one (§7).
- Fetch an address of its own choosing while it also holds private data. Those runs have no
  fetch tool, or one limited to the product's own hosts.
- Choose recipients. They come from lead records, not from text.
- Write to the fact sheet, the never-say list, an instruction layer or the knowledge base. It
  can propose. A proposal that rests on outside text says so, names the source, and is never
  accepted automatically, whatever the organization's setting for the learning ledger. The
  research on poisoned agent memory is the reason ([mcp_agent_platform][mcp] §10).
- Change its own model, budget or allow-list. The decision model never sees outside text
  ([22-agent-specs.md](22-agent-specs.md) §16.5).
- Start a run with a wider safety profile than its own.
- Pass free text upward unfenced. A result is checked against its schema, and a quoted passage
  stays fenced all the way up.
- Place a link that nobody chose. A link in a draft whose host is not the product's own, the
  venue's, or one the platform minted is flagged for the person by the Mechanical rules check.

A detector marks text that reads like an instruction to an agent, and the step shows the mark
in the run timeline. It informs the person and the evaluations. It is never a gate, because a
filter that works 95 times in 100 fails as a safety measure ([mcp_agent_platform][mcp] §5).

What remains: an agent can be talked into a poor draft or a wrong score. The checks catch part
of it, and the person's release is the gate.

## 10. The browser

This builds on [04-connections-and-browser.md](04-connections-and-browser.md) §7 and
[08-browser-control.md](../brainstorm/08-browser-control.md).

| Topic | How it is enforced |
|---|---|
| Sessions kept apart | Each session runs under its own system user, in its own directory, on its own display. The cloud broker is on a network with no path to the database or Redis. The browser's own sandbox is on |
| Private profile copies | A signed-in session starts from a private copy of its account's profile. The copy is written back only under the write-back rule of 08 §2, and the write-back finishes before the lock is released |
| One live session for an account | A lock on the account's row in `accounts`, so it holds across the account's two places, the runner and the cloud (D46, D58). Parallel work is tabs in that one browser |
| A crash after cookies changed | The profile is marked stale. The next session starts with a fresh sign-in, as a hand-off |
| A profile's home | The place where it was made: the cloud broker or one runner. An account may have one in each, each made by its own sign-in (D58). Another place is a fresh sign-in, never a file copy (D46). The protocol has no message that carries a profile |
| A cloud profile at rest | A file encrypted with a key of its own. The file is in the broker's volume, which no other container mounts. The key is in the database, wrapped with the organization's data key, and the broker has no path to the database. The broker gets the key with a session's pass, opens the profile in that session's own directory in memory, writes it back encrypted at close, and forgets the key (Proposed, D58) |
| Where a session runs | `accounts.runs_on`, decided by the broker when the session starts ([04](04-connections-and-browser.md) §7.1). The Operator and the task cannot choose the place. A session that runs is never moved |
| The allow-list | Set by the engine for the task, never by the Operator. Enforced twice: by the browser's own policy, which blocks every address except the list, and by the broker, which checks every request on the control channel: redirects, frames, new tabs and pop-ups included |
| Never allowed, whatever the task | Webmail hosts. The platform's own addresses. Private and local network addresses. Local files and the browser's internal pages |
| A locked browser | No downloads. No upload except a file the task attached. No printing, developer tools, extensions or private windows |
| The control channel and the live view | Bound inside the broker. They are reached only through the broker's relay, with a pass for one session |
| Signing in | The broker types from the vault as real key presses, after checking that the page's origin is the entry's origin. Never while a person is attached. The value never enters the page's scripts or a model's context. Google sign-in is a hand-off by default (04 §7) |
| No disguise | No CAPTCHA solving and no pretending. A challenge is a hand-off. The challenge rate per site is measured |

**The write rule** (Decided, D26): a write needs no approval unless it is inside a signed-in
user's web app scope.

- A session is **in a signed-in scope for a site** when it carries an account's profile and the
  page's origin is one that profile is signed in to (`browser_profiles.signed_in_origins`, new).
- `browser.read` can open an address on the allow-list, scroll, expand, follow a link and
  change tab. It cannot type or press a button. The venue's browser rule
  (`venues.browser_rule`, new) may name search and filter fields it may use, and says how
  often the browser may read there and whether it may ever write (08 §9).
- `browser.act` types, presses and submits. It is the one registry line whose release depends
  on the session: `person` inside a signed-in scope, `confirm` outside one. The test of 01 §10
  covers both branches.
- **Inside a signed-in scope**, the approval's payload names the address, each field with its
  value, and the control to press (§7). The broker checks every action against it. An action
  that is not in the payload is refused and becomes a hand-off.
- **A prompt typed into an AI engine while signed in** is a write in a signed-in scope, since
  it adds to the account's history. The prompts are released once, as a set: the payload holds
  every prompt, the engines, and how often the set runs (01 §3 lets a batch be approved once
  with its caps and dates). The broker checks each typed prompt against the released set, and
  a changed prompt needs a new release.
- **Outside one**, such as a directory's form, the text typed is a draft that passed the checks
  of 03 §5 and that a person approved once. Each submission is then `browser.act` with
  `confirm`. The action is recorded, and the organization's admin can tighten the rule in the
  autonomy table (D47).
- One gap is known: a plain link can change state on a badly built site. The venue's browser
  rule, the recording and the tracking of false completions bound it. They do not close it.

**Sign-in codes** (Decided, D48): the platform never reads one.

1. The mail reader fetches only threads that the platform itself started, by their thread ids.
   For any other message in the mailbox it asks for nothing: not the body and not the subject.
2. Webmail hosts are blocked in every browser session.
3. The broker never reads a code from a page and never types into a field meant for a one-time
   code. That step is a hand-off to the person, in the live view. On a phone the person may
   type the code into a field beside the live view: their key presses go straight to the
   focused field of the session and are kept nowhere (see the hand-off rules above).

A code that the broker computes from a seed the person stored in the vault is a stored secret,
typed like a password. It is not a code that was read.

**Hand-offs and recordings.**

- In a hand-off the input gate gives the browser to the person. The agent's input is paused,
  and no secret is typed while the person is attached.
- On a phone the live view is small, so a hand-off may show a field for a code beside it.
  What the person types there goes straight to the focused field of the session, as key
  presses, over the same channel as the live view. It is kept nowhere: not stored, not
  logged, not in a trace, not in the recording and not in the page's own state. The action
  log notes only that the person typed, as it does for any gap. No operation carries it, so
  no agent, no audit row and no model ever holds it. This is the person typing, and the
  platform still never reads a code (D48).
- A hand-off that nobody takes lapses after 60 minutes, with reminders at 5 and at 20
  minutes ([21-state-machines.md](21-state-machines.md) §14).
- Every session is recorded with an action log: who, what, on which element, when. The text of
  an approved write is in the log. A vault fill is logged as "filled the entry", never its
  value.
- The recorder drops the frames of a vault fill, and pauses while a person holds the keyboard.
  The log notes each gap.
- A cloud recording is a file under the organization's prefix in R2. A runner's recording stays
  on the machine and is streamed when asked for. They are kept 30 days by default, and the
  organization can shorten that.
- Watching or replaying one writes a row in the access log. No admin route reaches them (02
  §3).

**Signed-in sessions in the cloud** (Decided, D58, with proposed detail). Signed-in sessions
run in the cloud as well as on the runner, so an account that is signed in in the cloud has
its sign-in state on the server. What holds for it:

- **Who can never read it.** No agent: there is no operation that returns a profile, a cookie
  or a vault value, and `browser.vault_set` is write-only. No admin screen: `browser_profiles`,
  `vault_entries` and `recordings` are walled tables with no grant for the admin role and no
  admin route (§2, §12), and the admin API does not mount the broker's volume. "View as" does
  not show them. No model: a secret is typed by the broker outside any model's context.
- **Who can use it.** The broker, for one session at a time, inside that session's container,
  under the account's lock and the task's allow-list. The same write rule, hand-offs and
  recording hold as on a runner.
- **What someone who took over the server would get.** The master key, the broker's key and
  the profile files are all on that machine. So they could open the cloud profiles and the
  cloud vault entries, and act as the person on the sites those accounts are signed in to.
  This is stated plainly: encryption at rest protects against a stolen database, backup, log
  or volume, and not against a taken server. They would not get a runner's profiles or a
  runner's vault, which are not on the server.
- **What bounds it.** An account set to "Runner only" has no sign-in state on the server. The
  switch `cloud_signed_in` turns cloud sign-in off for an organization. `browser.profile_reset`
  deletes a cloud profile's file and key at once, and the person then signs out the other
  sessions on the site itself.
- **The walls are tested** on every change: the planted-secret test with a marker in a cloud
  vault entry and in a cloud profile's cookie, the admin role refused on the walled tables, and
  the broker's volume absent from every other container
  ([26-testing.md](26-testing.md) §9 and §13).

**Fetching without a browser.** `browser.fetch` resolves the name itself, refuses private,
local and cloud-metadata addresses and the platform's own names, connects to the address it
checked, and checks every redirect again, five at most. It reads only, takes text only, stops
at 10 MB or 20 seconds, names the platform honestly in its user agent, and makes at most one
request a second to a host.

## 11. The runner

The runner is the broker and browser on the customer's machine
([04-connections-and-browser.md](04-connections-and-browser.md) §8). In the internal phase it is
the owner's Mac mini (D56). It is the first place for signed-in work and no longer the only
one: an account may also be signed in in the cloud, and works there when the runner is off
(D58, §10).

| Topic | Design |
|---|---|
| Enrolling | On Accounts, after a fresh sign-in, the person gets a one-time code that lasts 10 minutes. It is out of an agent's reach (D34). The runner makes its own key pair on the machine and sends the public half with the code. The platform binds that key to the organization in `runners` |
| One outbound connection | The runner dials `runner.superseo.codonic.dev` on port 443 and opens no port of its own. It proves its key by signing a value the platform sends. Job assignment, the control channel and the relayed live view all travel on that one connection |
| Each session | Opened with a pass: signed by the platform, for one session, naming the account and the allow-list, good for 60 seconds, usable once. The runner checks the signature against the platform key it was given at enrolment |
| What the platform can ask | A closed list of messages in `packages/browser-protocol`: open a session, read, act, hand off, close, report health, check for an update. There is no message that runs a command, reads a file or opens a shell |
| What stays on the machine | The runner's own profiles and cookies, its vault, its recordings. The platform holds labels and health only. Nothing of these is copied to the cloud: an account's cloud profile is made by its own sign-in there (D58) |
| The local limit | A file on the machine lists the sites the runner will ever open. The person sets it when they connect an account. A pass that names a site outside it is refused, whoever signed it |
| Releases | Each release is signed with a key that is not on the server. The runner checks the signature before installing, checks itself after, and returns to the previous release if the check fails. The updater lives outside the stack it updates (08 §2) |
| Falling behind | The platform refuses work to a runner more than two releases or 30 days behind, and the app says why. The browser inside is updated on the same schedule, since the runner now carries its security fixes. The oldest release that still gets work, and the timings, are one policy for every runner: read with `runner.policy_get`, and changed only by the platform owner, with `runner.policy_set` and `confirm` |
| Revoking | `runner.revoke` ends the connection and refuses the key from then on. Enrolling again makes a new key and needs fresh sign-ins for its accounts |
| What the platform team sees | Version, health, last seen and session counts on AdminRunners. Never contents |

Two limits, stated plainly. A stolen runner key lets someone speak the protocol as that runner:
they receive passes for that organization's queued sessions, and nothing else. Revoking the key
ends it. And a platform that was itself taken over could drive enrolled runners, within each
runner's local list of sites. The local list bounds it, and the recording on the machine shows
it. A third came with D58: the runner keeps an account's sign-in state off the server only
for an account that has no cloud profile. "Runner only" is the setting for an account whose
sign-in state should never be on the server.

## 12. The admin app  (Decided, D56, with proposed detail)

**Decided:** the admin app and its MCP endpoint are not on the public internet. They are
reachable only over the owner's private network, or behind an access gate at the edge.

| Topic | Design |
|---|---|
| Reachability | The admin names resolve to the server's address on the owner's private network, and the edge serves them on that interface only ([25-running-it.md](25-running-it.md) §4). The admin MCP endpoint is exactly as reachable as the admin app, never more (D38) |
| Sign-in | Its own sessions, 12 hours, with the four platform roles of 02 §2. Scope filters which organizations a scoped admin sees |
| Its database role | `superseo_admin`, with no grant on the walled tables (§2) |
| A customer is named | An admin operation that touches one organization takes it as an explicit input, and writes a row to that organization's own access log (D48) |
| Agents | Read only and Administer, 8 hours each. Reading the screen returns labels only (D35). The bar says "administering", in a different colour (01 §5) |
| Model keys | Set there, write-only, with a live check. Never by an agent |
| Agent logins | Approved or refused by the person on the admin API's own approval page (`mcp.login_approve`, `mcp.login_refuse`, never an agent). The admin registry has its own `mcp` lines for the caller, the registry and the caller's logins |
| A `person` line | The platform owner approves it in the admin app, after a fresh sign-in, with `approval.approve`, or closes it with `approval.reject`. Both are out of an agent's reach. The request is seen where it was made, on AdminCustomers, and on AdminRecords. `customer.delete` is the one such line today |
| The platform's own team | `staff.list` reads it. Inviting a person, setting an admin role and removing a person (`staff.invite`, `staff.role_set`, `staff.remove`) are `DANGER` with `confirm` and out of an agent's reach (D34). No screen is drawn for them: in the internal phase the platform has one owner, who uses the `ops` tool |
| Stopping a customer's sending | Three stops, from the lightest. One mailbox, with `abuse.mailbox_suspend`: an admin can stop the one mailbox that does harm, which harms the customer less than stopping all of the organization's sending. All of one organization's sending, with `abuse.sending_suspend`. The organization itself, with `abuse.suspend`, for the owner. Each needs `confirm` and a reason, writes the customer's access log, and is told to the customer as "stopped by the platform: ask SuperSEO support". `abuse.mailbox_resume` lifts only the platform's own stop: a mailbox that paused itself still waits for its customer |

**"View as"**, on AdminSupport.

| Rule | Design |
|---|---|
| Who | The platform owner only. Never an agent |
| To start | A fresh sign-in and a typed reason. The two are the confirmation of `support.view_as_start`, which is `DANGER` with release `confirm` |
| How long | 30 minutes, then it ends by itself |
| What it is | An admin session that reads one organization through admin routes. It is not a sign-in as the customer, and it holds no member's session |
| What it cannot see | Anything behind the walls: mail, repository code, chats, browser sessions and recordings, secrets. Those screens show counts and health |
| What it cannot do | Read-only by default. Writing needs a second switch with its own reason, and even then it can never give an approval, release anything, connect an account, change a member or touch a credential |
| What the person on the other side sees | A banner that cannot be dismissed is shown to the platform owner. The customer sees each session in their own access log: who, when, how long, the reason |
| Where it is kept | A row of `support_sessions` (new, 27 §17), a platform table, with the reason, the times and whether writing was turned on. It is not a row of `sessions` |

## 13. Audit and the access log

| Log | Holds | Who reads it |
|---|---|---|
| `audit_log` | Every change: the operation, the record, both identities where there are two ("Dana Reyes via MCP, coding agent" or "supervisor of Pad, run 8f2"), the outcome, the time | The organization, on AccessLog. The platform's own changes, on AdminRecords |
| `access_log` | Reads that deserve a record: an agent reading a repository file or a mail thread, a person watching a recording, a support session, an admin operation that named the customer | The organization, on AccessLog |
| `mcp_calls` | Every call through a connector, refused ones included. No bodies | The person, on AgentLogins. The platform, on AdminRecords |
| Security events, in `security_events` (new, 27 §17) | A refresh token used twice, an approval whose hash did not match, a database refusal by policy, a pass refused by a runner, a possible injected instruction. Ids only | The platform's alerts ([25-running-it.md](25-running-it.md) §9), and the organization where it concerns it |

- The logs are written in the same transaction as the change they describe, so a change with
  no log row cannot exist.
- The serving roles can add rows to them and can neither change nor delete one.
- They are partitioned by month (02 §5). Each night a hash of the day's rows is written to R2
  beside the backup, so a later change to an old row can be shown.
- A log row holds ids and names, never content: no email text, no code, no secret.
- A refusal is logged with its reason, the level or role it needed, and who asked.

## 14. Rate limits

Limits are kept in Redis and applied in the pipeline. A refusal says which limit, and when to
try again.

| Limit | Starting value |
|---|---|
| Sign-in and emailed links | 5 an hour per address, 20 an hour per network address |
| The approval and token endpoints | 30 a minute per network address |
| Calls by one agent login | 120 a minute, with a burst of 30 |
| Showing in the page | 30 intents a minute, one navigation a second (guidelines §13) |
| Calls by one person in the page | 600 a minute |
| `superseo_wait` held open | 4 at a time per login |
| Size of an answer to an agent | 20,000 characters by default, 60,000 at most, with how to narrow the call |
| Runs started by one organization | 20 at a time. Further ones queue |
| `browser.fetch` and `browser.search` | 60 a minute per organization, one a second per host |
| Paid reads | The monthly read budget of the connection ([22-agent-specs.md](22-agent-specs.md) §8) |
| Model calls | The budgets of [22-agent-specs.md](22-agent-specs.md) §16.7 |
| Mail, posts and browser writes | Not rate limits but pacing: the caps of the sequence, the venue and the account (03 §5), checked at sending |

Every write takes an idempotency key, so a call that is retried after a limit or a timeout does
not act twice (01 §9).

## 15. Backups

How backups are made and restored is in [25-running-it.md](25-running-it.md) §8. What makes
them safe:

- A backup is encrypted on the server with a public key before it leaves. The private key is
  not on the server. Someone who takes the server cannot read old backups.
- The master key is not in a backup. A stolen backup and a stolen master key are two thefts.
- The server's R2 key can write to the backup bucket. A retention rule on the bucket keeps a
  backup from being deleted or overwritten before its age, so a stolen server key cannot erase
  them. Whether R2's rule does exactly this is to be checked when the bucket is made.
- Vault entries in a backup are sealed to a broker's or a runner's key, and stay sealed.
- Cloud profile files are in no backup (D58, [25-running-it.md](25-running-it.md) §8). A
  backup holds only a profile's wrapped key, which opens nothing without the file and the
  master key. A lost profile is a fresh sign-in.
- A restore is rehearsed every month, into a scratch database, and its result is checked.
- Deleting an organization removes its rows and files at once (02 §5). Its rows leave the
  backups as the backups age out, 35 days at the longest.

## 16. The threat table

| What could go wrong | How it is stopped | How it is noticed |
|---|---|---|
| A member of one organization reads another's rows | The route filters by organization, and the database policy refuses what a faulty query asks for (§2) | A policy refusal is a security event. The isolation test runs on every change |
| A fault in an admin route exposes mail or code | The admin API's database role has no grant on those tables | A permission error in the admin API pages the owner |
| A Viewer, or an agent at Read only, writes | The role check in the route. The agent's tool list is cut to its level | Refused calls in `mcp_calls` and the audit log |
| A coding agent sends email by itself | The send is a `person` release: it stores a request and answers `pending_approval` (§7) | The request is in Approvals |
| A script answers a confirmation prompt for the person | No prompt inside a client is an approval. Only `approval.give`, under a first-party session, is | Nothing to notice: the path does not exist |
| An agent approves its own request | `approval.give` refuses every caller but a person, and every token (§6) | A refused call, logged |
| The text is changed after it was approved | The sender hashes what it is about to send and compares (§7) | A hash mismatch is a security event and pages |
| The person approves a summary that hides what is sent | The page draws the payload itself | The fingerprint on the approval and on the placement match |
| A stolen agent token is used | 15-minute access tokens. A refresh token used twice ends the login | The security event. Last use and calls on AgentLogins |
| A main-server token is tried on the admin server | Tokens are bound to their server (§5) | A 401 in the admin call log |
| A web page calls the MCP endpoint from someone's browser | The `Origin` check | Refused calls |
| A reply or a page tells an agent to send data out | The rule of two: a run that holds private data and outside text has no outward tool (§9.2) | The injected-instruction mark in the run timeline |
| A page tells the Operator to open another site | The allow-list, enforced by the browser and the broker (§10) | A blocked request in the action log |
| A page tells the Operator to post or change a setting while signed in | Every state-changing action in a signed-in scope is checked against an approved payload | A refused action and a hand-off |
| A forum thread poisons what the platform "learned" | Outside text can only become a proposal, labelled, never accepted automatically (§9.3). Every item has a rollback (03 §9) | The proposal in the ledger shows its source |
| A draft claims something untrue | The Fact sheet check, the Reviewer on another provider, and the person's release (03 §5) | `guardrail_checks`, and defects found after a pass |
| A secret leaks through a log, a trace or an answer | Secret fields are removed in the pipeline. Secrets are never in a prompt (§8) | The planted-secret test. A token-shaped string in a log raises an alert |
| The database or a backup is stolen | Secrets are encrypted with keys that are not in it. Vault entries are sealed to another machine. Backups are encrypted to a key that is off the server | An unknown read of the bucket in R2's own log |
| The server itself is taken over | Not stopped for what the server holds: cloud profiles and cloud vault entries can be opened there (§10). Runner profiles and runner vaults are not on it, and an account set to "Runner only" has nothing there. Afterwards: `browser.profile_reset` on every cloud profile, sign out the other sessions on each site, change the passwords, the master key and the broker's key | The alerts of [25-running-it.md](25-running-it.md) §9. A site's own notice of a new sign-in |
| The platform reads a sign-in code | The mail reader fetches only its own threads. Webmail is blocked. The broker hands off (§10) | A hand-off appears where a code is asked for |
| Two sessions use one account at once and the site logs it out | The lock per account, and the write-back before release | Sign-outs and challenges per site are counted |
| A phishing page gets a password typed into it | The broker checks the page's origin against the vault entry before typing | A refused fill in the action log |
| Someone on the internet reaches the admin app | It is not served on a public address (§12) | An outside check that the admin names do not answer |
| A member of the platform team reads a customer's data | The walls. "View as" is owner only, timed, with a reason | The customer's own access log |
| A stolen runner key | It receives only that organization's passes. `runner.revoke` ends it | Two connections with one key. A runner seen from a new address |
| A false runner release | The runner checks the signature with a key that is not on the server | A failed check is reported by the runner |
| The platform is made to fetch an internal address | `browser.fetch` refuses private and local addresses, and checks redirects (§10) | Refused fetches are counted |
| A burst of calls, or a loop in an agent | Rate limits, the step ceiling, the budget (§14) | Limit refusals and `stopped_budget` runs |
| A provider key is used up or abused | Budgets, a ceiling per provider in the admin app, and a key that can be changed in a minute | The spend alert |
| An attacker fills the mailbox to trigger sends | Nothing inbound can make anything go out. A reply stops or holds a sequence. It never starts one | |
| A leaked hidden platform prompt through chat | The leak check on chat answers. This deters and does not guarantee (05 §4) | Marked answers are counted per organization |

## 17. Build order

| Phase ([06-phases.md](06-phases.md)) | From this chapter |
|---|---|
| 0 | The caller settings, the policies and the database roles. Sessions and sign-in. The audit log, written in the transaction. Secret fields removed in the pipeline. OAuth with levels, the organization picker and token rotation. The `agents: never` refusal. Rate limits. Encrypted backups |
| 1 | `source.read` with the access log. The fence for outside text. Safety profiles in the run engine. `browser.fetch` with its address checks |
| 2 | Approvals: the payload, the hash, `approval.give`, the check at sending. The phone's unlock before an approval |
| 3 | `connection_secrets` and the organization's data keys. The broker's isolation and the allow-list twice over, for open-web sessions |
| 4 | The mail reader's own-threads rule. The check of the do-not-contact list at sending |
| 5 | Signed-in sessions in the cloud: the vault sealed in the page, the encrypted profile files and their keys, the write rule, hand-offs and recordings. Then the runner: enrolment, passes, the local list, signed releases. Then the placement of a session by `runs_on` and the lock across both places (D58) |
| 7 | The admin app on the private network, its database role, "view as", the customer's access log for support |
| 9 | A second review of every limit and lifetime here, before anyone else is let in |

[mcp]: ../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/mcp_agent_platform.md
[browser]: ../../research_notes/SuperSEO%20discovery%20and%20outreach%20research/agent_browser_control.md
