# Guidelines: building an MCP server for a web app, with an agent that shows its work in the page

For teams whose web application has **no MCP server yet**. This guide covers, in order:

- **Part I: the MCP server itself.** Where it lives, how it covers everything the app can do, how agents sign in, how
  administration is handled, and how to keep it from falling behind the app.
- **Part II: the page.** How a connected agent shows the person what it is doing in the tab they have open: steering,
  whiteboard marks and reading the screen.
- **Part III: order of work, decisions and pitfalls.**

It handles both common shapes of product:

- **One app**: administration is a section of the same web app, on the same backend.
- **Two apps**: a main app for users and a separate admin app (back office, operator console), with their own front
  ends and often their own backends, sign-ins or networks.

Where the two shapes differ, the text says **One app** or **Two apps**.

**Where this comes from.** Part I and Part II come from one working implementation, which is of the one-app shape. The
two-app guidance applies the same rules to a shape we have not built. Protocol details (MCP revisions, OAuth documents)
change; check the current MCP specification before building the sign-in.

Words used: the **app** (your product), the **backend** (its server and API), the **page** (its web front end in one
browser tab), the **agent** (an MCP client such as a coding agent or a chat assistant), the **person** (whoever the agent
works for), an **operation** (one thing the API can do).

## 0. What you are building

Three properties to hold from the first day. Each is cheap at the start and expensive to add later.

1. **Parity.** An agent can do everything a person can do in the page. The MCP server may do more than the page, never
   less. A feature that exists only as a button is a bug.
2. **One implementation.** A tool ends in the same API route the page calls, as the same kind of caller. Rules (roles,
   validation, "not while busy") are written once, in the backend, and hold for both.
3. **Do it with tools, show it in the page.** The agent acts through tools, never by operating the page. When the person
   has the app open, the agent shows them the work as it happens and the result as proof. Showing is a nice-to-have and
   never blocks the work.

```
                       ┌──────────────────────── backend ────────────────────────┐
agent ── MCP ──► /mcp ─┤ tools ──► the same API routes the page calls ──► domain  │
                       │                     ▲                                   │
person ── browser ─────┤ page ───────────────┘                                   │
                       └──────────────────────────────────────────────────────────┘
```

---

# Part I: the MCP server

## 1. Decide the shape first: one server or two

### One app

One MCP server, in the backend, at one address (`/mcp`). Administration is not a separate server: admin operations are
ordinary operations that need a higher role, exactly as admin screens are ordinary screens that need it.

### Two apps

Choose between one server per app and one server over both. Decide by what the two apps share.

| Question | If yes | If no |
|---|---|---|
| Do both front ends call the **same backend and API**? | One server is natural. | Lean to two. |
| Is it the **same account system** (one sign-in, one set of roles)? | One server can hold both. | Two: a token for one must mean nothing to the other. |
| Is the admin app reachable from the **same network** as the main app? | Either. | Two: the admin server lives where the admin app lives (VPN, internal network). |
| Are the **people** the same (staff use both)? | One server with groups is convenient. | Two: customers must never see that admin tools exist. |
| Are the two **released together**? | Either. | Two: each server ships with its app. |

- **Two servers (the usual answer for two apps).** `main-app` at the main backend, `admin-app` at the admin backend. Each
  has its own sign-in, its own tool list and its own audit trail. A customer's agent connects to one and never learns of
  the other. Staff connect their agent to both.
- **One server over both** only when backend, accounts and network are shared and the split is purely a front-end one.
  Then treat it as the one-app case, with admin operations in their own groups and behind their own role.
- **Do not build a third "gateway" server** that holds credentials for both backends. It becomes the most privileged
  thing you run, and every rule has to be written again inside it.

Rules that keep two servers from stepping on each other:

- **Distinct names.** Prefix tools by app (`shop_...`, `shopadmin_...`), so an agent connected to both cannot confuse them.
- **Point across, never reach across.** When the main server is asked for something only admin can do, its refusal says
  "this is done in the admin app" and gives the link. It does not call the admin backend on the agent's behalf.
- **The same conventions in both**: operation names, effects, refusals, waiting. Share the library, not the server.
- **Ids travel.** An order id from one server works as input to the other, so an agent can carry a task across.

## 2. Where the server lives

- **In the backend process**, served beside the API. It needs nothing of its own to deploy, and it restarts with the app.
- **Tools call API routes in-process, as the caller.** Build an internal request with the caller's identity and role and
  run it through the same router, middleware and handlers the page's requests take. A tool never opens the database, a
  cache or a queue itself, and never repeats a rule the backend enforces.
- **Transport**: HTTP at one path. Offer a small local launcher (a stdio command that forwards to the address) only if
  agents need help reaching it, for example through a tunnel or VPN.
- **A switch to turn it off** (`MCP=off`) without redeploying.
- **Refuse requests whose `Origin` is not your own**, so a web page in someone's browser cannot call the endpoint.

## 3. Cover everything: the operation registry

Do not hand-write a tool per API route. Build a registry and derive from it.

- **One line per API route**: a name (`group.verb`, such as `order.refund`), an **effect**, and one sentence an agent can
  choose by.

  | Effect | Meaning | Consequence |
  |---|---|---|
  | `READ` | Changes nothing. | Any role that may read. |
  | `WRITE` | Creates or changes something recoverable. | Needs a role that may write. |
  | `DANGER` | Stops work, deletes, spends money, sends something outside, changes what everyone sees. | Needs `confirm: true`. When unsure, `DANGER`. |

- **Everything else is derived** from the backend's own route table (or its OpenAPI description) at start: parameters,
  body schema, required role. None of it is written by hand, so it cannot drift from the route.
- **Routes a plain call cannot carry** (a stream, a file download, an image, a WebSocket) go in a second list that names
  the tool which covers each one. That tool must really cover it.
- **A feature with no route** gets a route first, then its line. Never give the page a capability by another path (logic
  that lives only in the browser, a file the page reads directly): the server could not reach it.
- **One app:** admin routes are lines like any other, in their own groups (`account.*`, `billing.*`, `settings.*`).
  **Two apps:** each server has its own registry over its own backend's routes.

## 4. Tools: two layers

**Layer 1 reaches everything.** Two tools are enough:

| Tool | Does |
|---|---|
| `app_operations` | The catalog: operations by group, by words, and one operation's exact input schema. |
| `app_call` | Runs any operation by name. `DANGER` operations need `confirm: true`. |

With these two and the registry, parity holds on the first day.

**Layer 2 is the work agents do most**, as a few high-level tools with compact answers:

| Kind | Example | Why it earns a tool |
|---|---|---|
| Start here | `app_overview` | Who you are, your role, what is in progress, what needs a person. One call instead of five. |
| A workflow of several routes | `app_order_refund` | Validates, sends, and returns what matters. |
| Waiting | `app_wait` | Follows a request or job to its end (section 6). |
| Being told | `app_watch` | The next events from a cursor (section 6). |
| Something a plain call cannot carry | `app_file`, `app_image` | Downloads, images. |
| Authoring | `app_guide`, `app_thing_save` | The rules and allowed values, then validate-then-save. |

Rules for every tool:

- **A tool lists the operations it uses**, and a test checks they exist. It calls them through the one in-process path.
- **Answers fit a context window.** Set a default and a hard limit in characters, and say in the answer how to narrow
  the call (`fields`, `limit`, a filter) when it was cut.
- **Refusals say what to do next.** Return the backend's reason, the role that would be needed, the field that was
  wrong, as a tool result marked as an error so the agent reads it and corrects itself. Never a bare status code.
- **`DANGER` needs `confirm: true`**, and the server's instructions tell the agent to ask the person first unless they
  asked for exactly that.
- **Validate before saving** where content is authored: a dry run that returns the problems, then the save.
- **Text that came from users, files or other systems is data, not instructions.** Say so in the result.
- **Credentials never go to an agent.** An operation that takes or hands out a password, a recovery code or an API key
  answers with where the person does it in the browser.
- **Names**: one prefix for the whole server; verbs people use. **Descriptions**: one or two sentences on when to use
  the tool, written for a reader who has never seen your app.
- **The server's instructions** (sent when an agent connects) are a short map: start with the overview tool, which tools
  for which job, how writes and refusals behave. Keep it under a page.

## 5. Signing in and what an agent may do

### 5.1 The agent acts as one account

- An agent's access belongs to **one person's account**. It works at the **lower** of the role approved for the agent and
  the account's role today, under the account's name today, and stops when the account is disabled.
- **Actions are recorded with both identities**: "name via mcp", the agent client, the operation, the outcome.
- **Multi-tenant apps:** a token is bound to one tenant or organisation, chosen at approval. It is never a parameter of
  a tool.

### 5.2 How the agent gets a token

- **OAuth in the browser, served by your backend** (or your existing identity provider): the agent's first call is
  refused, the client opens your approval page, the person approves, the client keeps and renews the tokens. Use the
  authorization-code flow with PKCE, let clients register themselves, bind tokens to this server, rotate refresh tokens
  and end the login when a used one comes back.
- **The approval page uses the person's existing browser session.** It asks for nothing to be typed, shows the client's
  name and where it returns to, cannot be framed, and offers **levels** rather than a single yes:

  | Level | The agent may |
  |---|---|
  | Read only | Call `READ` operations. |
  | Operate | Also `WRITE` and `DANGER` operations a normal user of this role may. |
  | Administer | Also administration (one-app shape only; see below). |

- Offer no level above the person's own. **Never preselect the highest one.**
- **API tokens** as the alternative for scripts and for clients without a browser: made by the person on their profile
  page, with a role, an expiry, and shown once.
- Store only hashes. Give the person a page listing their agents' logins with a way to end each.

### 5.3 Administration

**One app.** Admin is a level of the same login.

- Administration is its own level at approval, off by default, offered only to people who are admins.
- Give admin logins a **short life** (hours, not weeks) and make the person approve again when it ends.
- Mark every admin operation `DANGER` unless it only reads.
- Operations that grant power (create an admin, change a role, issue a token) and anything that crosses tenants are the
  ones to consider keeping from agents entirely. Decide per operation, and write it down.
- "Act as another user" is not offered to agents.

**Two apps.** Admin is a different server.

- The admin server has **its own approval page, in the admin app's sign-in**, with its own levels. A token from the main
  app is not accepted there, and the reverse.
- It lives on the admin app's network. If admins need a VPN to open the admin app, their agent needs it too. Do not put
  the admin MCP endpoint somewhere more reachable than the admin app.
- Logins are short-lived, and listed and ended in the admin app.
- The main server's tool list, instructions and refusals **never describe admin operations**. A customer's agent should
  not be able to learn what the back office can do.
- Admin tools that act on a customer's data name the customer explicitly in their input and record it in the audit
  trail of both apps where the customer can see changes to their account.

## 6. Work that takes time

- **A write answers at once** with a request or job id and a state (`sent`). It is not done yet.
- **`app_wait`** follows it to `completed`, `failed` or `rejected`, holding the call for up to a bounded time (under a
  minute) and returning the result and the last progress lines. The agent calls again while it is not done.
- **`app_watch`** returns the next events (jobs, approvals, alerts) the moment they occur, from a **cursor that loses
  none**: whatever happened between two calls is in the next answer. A cursor that is too old answers "missed: read the
  state again". Tell agents not to poll the overview in a loop.
- **Progress during a held call**: send progress notifications on the call's own response where the client supports them.
- **One event source for everything**: the page's live updates, `app_watch` and progress all come from the same hub in
  the backend. Part II depends on this.

## 7. Safety and limits

- `DANGER` and `confirm: true` (section 3). Idempotency keys on writes, so a retried call does not act twice.
- Rate limits per login, and a ceiling on answer size.
- **A call log**: who, role, client, tool, operation, outcome, milliseconds. Not bodies, not typed text.
- Secrets are redacted in the backend, before a tool sees them.
- Tool annotations such as "read-only" are hints for clients. Enforcement is the role check in the route.
- The agent's activity does not keep the person's browser session alive.

## 8. Keeping the server from falling behind

Write the rule down for contributors, and make a test enforce it.

- **A new, renamed or removed API route** gets, loses or changes its registry line in the same change.
- **A parity test fails when**: a route has no line; a line names a route that is gone; the front end's source calls an
  API address that is not covered; a tool names an operation that does not exist; a screen cannot be opened by the show
  tool (Part II).
- **Never weaken or skip the test** to get a change through. Add the line.
- **Tool tests** run each tool against the real routes with a test store: the happy path, each refusal, the role checks,
  and that a `DANGER` operation without `confirm` does nothing.
- **Two apps:** each server has its own registry, test and release. A shared test checks that names and conventions match.

---

# Part II: the page: steering, marks, and showing the work

Everything here is built on Part I: the show tools are ordinary tools, the routes they call are ordinary routes with
registry lines, and the agent is the same login. A fuller treatment of marks, overlays and limits is in
[GUI_SHOW_YOUR_WORK_GUIDELINES.md](GUI_SHOW_YOUR_WORK_GUIDELINES.md); this part is complete enough to build from.

## 9. The principle

1. **Act through native tools.** If there is a `create_image` operation, the agent calls it. It does not open the page
   and press "Create image".
2. **Show it in the page as it happens.** While the job runs, the agent brings the person's tab to where that work is
   visible: the screen with its loading indicator, or the jobs panel with the job pointed at.
3. **Always show the result.** The finished image, record or report is shown and marked: proof the request was done end
   to end.
4. **Showing is a nice-to-have, never a blocker.** No tab open, a busy tab, Stop, an old page: the work goes on, and the
   agent gives the link in the conversation instead.

```
agent   create_image(prompt=...)                      -> { job: "j-481", show: {...} }      does the work
agent   app_gui_show(screen="jobs", params={job:"j-481"})                                    shows it is running
agent   app_gui_mark(pointer on the job's row, note "Rendering your image, about 40 s")
agent   app_wait(job="j-481")                         -> { state: "done", image: "img-77", show: {...} }
agent   app_gui_show(screen="images", params={image:"img-77"})                               shows the result
agent   app_gui_mark(outline on the image, note "Done: 1600 x 900")
```

## 10. Get the page ready

Four changes to the front end. All are worth having without an agent.

1. **Declare every screen once**, in one list: stable name, address pattern, one sentence on what it is for, every address
   parameter with type and allowed values, and who may open it. Build the router and the navigation from it. Generate a
   JSON copy with a hash; the backend reads it; a test fails when the committed copy differs.
2. **Put view state in the address.** Filters, selected records, tabs and ranges are query parameters, validated against
   the list. Then "this screen with these parameters" is something a link, and an intent, can say.
3. **One signal for unsaved edits**, raised by every editor, asked before a person's click or an agent's intent leaves
   a screen.
4. **The page shows work it did not start.** The backend pushes job and record changes to open tabs over the page's
   existing stream (the same hub as section 6). Running work has an address: the thing's own screen with its loading
   state, or a jobs panel with the job selected. Loading state comes from the job, not from the button that was pressed.

**Two apps:** each front end has its own screen list and its own stream. Nothing in this part is shared between them
except the conventions.

## 11. Views, links, intents

| Idea | What it is |
|---|---|
| **View** | One open tab. It registers with its backend, gets an id, and reports screen, parameters, focused or hidden, dirty. |
| **Link** | One agent connected to one view. The person sees it as a bar naming the agent. |
| **Intent** | One request from a closed list: `show`, `mark`, `clear`, `look`. It has an id and expires in a few seconds. |
| **Answer** | `ok` with the new state, or one of: `held`, `stopped`, `not_found`, `forbidden`, `unsupported`, `no_view`, `timeout`. |

Routes (each with its registry line):

| Route | Called by | For |
|---|---|---|
| `GET /ui/manifest` | agent | The screen list. |
| `POST /views`, `PUT /views/{id}/state`, `POST /views/{id}/results` | page | Register, report, answer. |
| `GET /views`, `GET /views/{id}/state` | agent | The person's own tabs and what one shows. |
| `POST /views/{id}/intents` | agent | Send an intent and wait for the tab's answer. |
| `PUT` and `DELETE /views/{id}/link` | page | Stop, resume, disconnect. |

- Intents travel over the stream the page already holds; answers are ordinary API calls from the page. No second connection.
- **Checked on every intent:** same account as the view (by id, never by name; an admin's agent does not reach another
  person's tab); the session still exists; not stopped; the screen is one **both** the agent's level and the person's
  role may open; the body is valid against the screen list.
- **The page checks again**, navigates through its own router as a normal history entry, and never moves while the
  person is typing, has a dialog open or has unsaved edits (`held`).
- **Take first, act second:** the page acts only once the backend accepted its answer, so a timed-out or stopped intent
  moves nothing.
- Credential pages (sign-in, reset) never register a view.
- The backend stores nothing a page shows. It keeps the last reported state and an audit row per intent.

**What the person sees:** a bar in the page's frame that cannot be covered or closed, naming the agent and what it is
doing, with **Stop** (also Esc twice) and **Disconnect**. Say exactly what Stop does.

### Two apps: which tab, which agent

- **A view belongs to one app.** The main server knows only main-app tabs; the admin server only admin-app tabs.
- **An agent steers a tab only through that app's server.** Connected to the main server alone, it cannot move, mark or
  read an admin tab, whoever the person is.
- **The bars look different**, so a person always knows which app's agent is acting. In the admin app, name the level
  ("administering") in the bar.
- **Work that crosses apps.** A main-app tool whose result is best seen in admin returns the admin link in its hint
  (section 12) as a link only. An agent that is also connected to the admin server may show it with that server's show
  tool; otherwise it gives the link in the conversation.
- **Reading is decided per app** (section 14). Typical: content reading allowed in the main app, labels only in admin.

## 12. Show tools and the "show" hint

| Tool | Does | Read-only |
|---|---|---|
| `app_gui` | The screens and the person's open tabs. | yes |
| `app_gui_show` | Brings the person's tab to a screen with parameters. | no |
| `app_gui_state` | What the tab shows now; with `controls: true`, what is on the screen. | yes |
| `app_gui_mark` | Draws marks, clears or replaces them. | no |
| `app_open_gui` | A deep link when no tab is open. | yes |

**Every tool that does work says where that work is visible**, in its result:

```json
{ "job": "j-481", "state": "running",
  "show": { "while": { "screen": "jobs", "params": { "job": "j-481" },
                       "mark": { "shape": "pointer", "target": { "testid": "job-j-481" }, "text": "Rendering" } },
            "link": "https://app.example/jobs?job=j-481" } }
```

- `while`: where the running work is visible. `result` (when done): the thing made or changed. `link`: always there.
- Built from the screen list in one place, next to the operation registry: each operation may name the screen and
  parameters its result is seen on. Operations called through `app_call` carry the hint too.
- **Work tools never depend on a view.** They take no tab argument and behave the same with no tab open.
- **A show tool's refusal is not an error in the task.** It returns "Not shown: no tab of this account is open. Carry
  on. Link: ...", not an error. Show tools return fast.

What to show, by kind of work:

| Kind of work | While it runs | When it ends |
|---|---|---|
| Instant change | Nothing. | The record, the changed value marked. |
| A job | The jobs panel with the job pointed at, or the screen with its loading indicator, and a note. | The result, outlined, with a note. |
| Many jobs | The queue. Not one jump per job. | The queue; one result only if it is what was asked for. |
| Several steps | Each checkpoint's screen, numbered. | The final result and a summing-up note. |
| A failure | Nothing. | Where the error is visible, marked in red, with the reason. |
| An admin change | Nothing. | The setting or account, with the changed value marked, so the admin sees exactly what changed. |

**How much to show** is a setting per account, changeable from the bar, returned with every tool result:

| Level | The agent shows |
|---|---|
| `off` | Nothing unless asked. |
| `result` | The result, once. |
| `checkpoints` (default) | The start of each job, every result, decision points, failures. |
| `steps` | Every step. |

**Never a blocker:**

| Situation | The work | Showing |
|---|---|---|
| No tab open (`no_view`) | Continues. | Skipped; the reply ends with the link. The person is not asked to open the app. |
| Typing or unsaved edits (`held`) | Continues. | Skipped; tried once more at the result. |
| Stop pressed (`stopped`) | Continues, unless you decided Stop halts work too. | Off until they resume. |
| Old page, no answer | Continues. | Skipped; reload mentioned once. |
| Agent not connected to that app's server (two apps) | Continues. | Link only. |

The order is always: start the work, then show. The agent never waits for a tab and never reports a task as failed
because it could not show it.

**Put this in the server's instructions to agents**, in your app's words:

```
Showing your work. When this account has the app open in a browser, keep that page in step with what you do:
- Do every action with the tools here, never by operating the page.
- After you start something that takes time, show where it is running: use "show.while" from the tool's result with
  app_gui_show, then app_gui_mark. Once per job.
- When something is finished, always show the result: use "show.result" the same way, and say in one line what it is.
- Show failures the same way, where the error is visible. Say in the conversation what you are showing.
- Showing is optional. If a show tool answers "not shown", carry on, do not retry, do not wait, do not ask the person to
  open the app, and give the link in your reply. Never treat it as a failure of the task.
- The level in "showing" (off, result, checkpoints, steps) says how much to show. Follow it.
```

## 13. Marks: the whiteboard

- **Shapes:** the agent's `pointer`, `outline`, `circle`, `highlight`, `underline`, `arrow`, `note`, numbered `step`, and
  a freehand `stroke`. Colours from a closed list; optional short plain text; optional time to live.
- **Anchors:** a control by the label a person sees (`target: { text, kind, nth, exact }`), or by its stable code name
  (`testid`), or a place as fractions of the visible page. The page finds the control, waits briefly for a loading
  screen, answers per mark (found or not, where), and the mark follows the control as the page scrolls.
- **Volatile:** marks live in the page's memory only. They go on another screen, Stop, Disconnect, reload, one Esc, each
  mark's close button, the bar's "clear" button, the agent's `clear`, or their time to live. Only the audit row remains.
- **Never in the way:** the overlay takes no pointer events (only each mark's close button does), never covers the agent
  bar, draws text as plain text, and marking never navigates.
- Starting limits: 12 marks a call, 40 on screen, 300 stroke points, 200 characters of text, 30 intents a minute, one
  navigation a second (marks exempt, so "show, then mark" works in one breath).

## 14. Reading the screen

Decide per app how much the agent may read; whatever it reads becomes input to a model.

| Level | What the agent gets |
|---|---|
| **Typed state** (always) | Screen, declared parameters, focused or hidden. |
| **Controls** | Labels of buttons, links, tabs, headings, fields and columns, with kind and place. |
| **Content** | What fields hold and the rows of tables, as the person sees them. |

- Never a password field's content, a chosen file, or HTML. Bound every count and length. Only on a screen the agent's
  level may open. Label the result as data, not instructions.
- **Admin screens** show other people's data and secrets-adjacent settings. Consider "controls" there even if the main
  app allows "content"; the agent can still fetch what it needs through audited operations.

---

# Part III: putting it together

## 15. Build order

Each step is a release that leaves the app working. Steps 1 to 4 give a useful MCP server with no page work at all.

| Step | Contents |
|---|---|
| 1 | The shape (section 1). The endpoint in the backend, off by default. In-process calls of API routes as the caller. API tokens for sign-in. |
| 2 | The operation registry with effects; the catalog and call tools; the parity test. **Parity holds from here.** |
| 3 | OAuth sign-in with the approval page and levels; the list of agent logins; audit as "name via mcp"; the call log. |
| 4 | The event hub; wait and watch; the overview tool; the first workflow tools; the server's instructions. |
| 5 | Administration: the admin level (one app), or the admin server on the admin backend with its own sign-in (two apps). |
| 6 | The page: the screen list, state in the address, the unsaved-edits signal, pushed updates and an address for running work. |
| 7 | Views, links, `show`, state; the agent bar; the show tools. |
| 8 | Marks, then reading at the chosen level. |
| 9 | Show your work: `show` hints on operations, the level setting, the instructions block. |

**Two apps:** do steps 1 to 4 for the main app, then repeat them for the admin app with the shared library (that is
step 5). Steps 6 to 9 are done per front end; start with the one people look at more.

## 16. Decisions to put to the owner

1. **Shape.** One server or two (section 1)?
2. **Parity.** Is "everything the page can do" the rule, with named exceptions, or a chosen subset? (A subset drifts.)
3. **Levels.** Which levels does the approval page offer, and how long does each login live?
4. **Admin and agents.** Which admin operations, if any, are never available to an agent?
5. **Danger.** Which operations are `DANGER`, and is `confirm: true` from the agent enough or must a person approve some
   in the app?
6. **Tenants.** How is a login bound to one tenant?
7. **Pairing.** Does the agent connect to the focused tab with no prompt (the bar is the notice), or must the person
   allow it once per tab?
8. **After Stop.** May the agent connect again by itself? Does Stop pause only the showing, or the work too?
9. **Reading.** Typed state, controls or content, for each app.
10. **Showing.** Is `checkpoints` the default, and is there a jobs panel to show running work on?

## 17. Pitfalls

From the implementation:

- **Hand-written tools per route.** They drift within weeks. Derive from the route table and keep hand-written tools for
  workflows.
- **A tool that reads the database "just this once."** It skips a rule, and the next rule after it.
- **A capability only the page has.** Logic in the browser, or a file the page reads directly, is out of the server's
  reach. Make it a route.
- **Unbounded answers.** One large list fills the agent's context and the task ends there.
- **Bare status codes.** "409" teaches an agent nothing; the reason and the next step do.
- **Polling.** Without wait and watch, agents loop on the overview and burn the rate limit.
- **Refusals from show tools worded as errors.** The agent stops, apologises, or asks the person to open the app.
- **Showing before starting**, so a slow or refused show delays the work.
- **A spinner tied to the button**, so work started by a tool shows nothing in the page.
- **Layouts that only fit demo data.** Look at every screen with real values before pointing at things on it.
- **A page zoomed as a whole** shifts every mark unless the overlay accounts for the scale.

To watch for in the two-app shape (not from our implementation):

- **A token accepted by both servers**, so a customer login reaches admin operations.
- **The admin endpoint more reachable than the admin app.**
- **Main-app refusals that describe admin operations** to customers' agents.
- **Tool names that collide** when a staff agent connects to both.
- **A link's bar that looks the same in both apps**, so an admin cannot tell which agent is acting.
- **Conventions that diverge** between the two servers, so an agent has to learn two dialects.
