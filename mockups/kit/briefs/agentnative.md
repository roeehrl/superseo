# Group `agentnative`: a coding agent works here too

Folder `mockups/screens/agentnative/`. Page `setup`, row `Agent native`.

These screens show the heart of the product: everything the page can do, a coding agent can
do through the MCP connector, with the same rules, and it shows its work in the person's open
page. Read `docs/guidelines/mcp-server-guidelines.md` whole and
`docs/design/01-operations-and-mcp.md` whole before designing.

| name | title | order | shell | nav | mode | crumbs |
|---|---|---|---|---|---|---|
| AgentLogins | Agent logins | 11 | app | settings | | Codonic / Settings / Agent logins |
| OAuthApprove | A coding agent asks to connect | 12 | bare | | | |
| Operations | The operation catalog | 13 | app | settings | power | Codonic / Settings / Operations |
| AccessLog | Access log | 14 | app | settings | | Codonic / Settings / Access log |
| CommandPalette | Command palette | 15 | app | today | | Codonic / Today |
| AgentShowing | An agent shows its work in the page | 16 | app | today | | Codonic / MrFix / Small studios / LinkedIn post |
| ShowTheCall | Every button can show its call | 17 | app | approvals | power | Codonic / Approvals |

## AgentLogins
The agent logins: Dana's coding agent (level Operate, bound to Codonic, when it was created,
when it renews, its last call, calls in 24 hours). The three levels and what each allows:
Read only, Operate, Administer (8 hours). A card for connecting a coding agent: the server's
address and the one line of configuration (`.code`). What no agent can ever do: touch
credentials, issue tokens, enrol a runner, change members and roles, give an approval. Revoke.

## OAuthApprove
The page a coding agent opens to ask for access. "A coding agent wants to work in Codonic as
you." The client's name. The organization (one per login). The level, as three choices with
plain words on what each allows. What it can never do. How long it lasts. Approve and Deny.
Signed in as Dana.

## Operations
The catalog of everything the product can do: one line per operation. Search. The groups on
one side. A table: the name (`draft.save`), the effect (`READ`, `WRITE`, `DANGER`), the
release (`none`, `confirm`, `person`), whether agents may call it (or where a person does it),
and its one sentence. One operation open: its parameters (`.code`), the call a coding agent
makes (`.code dark`), and the screen where its result shows. The count of operations by
effect, and the statement of parity with the short list of named exceptions.

## AccessLog
Who did what: people, the platform's agents, coding agent logins, and any support session.
Each row: when, who (`.av` or `.ag`), the operation, its effect, how it was released (approved
by whom, pending, or refused), and from where (app, MCP, phone). One refusal open, with its
reason, the level it needed, and what to do next.

## CommandPalette
The Today screen with the command palette open over it (`.scrim` and `.modal`; give
`.content` `position: relative` and some content beneath). The person typed "sample". Results
in groups: operations (with effect chips), screens, products, recent. Keyboard hints.

## AgentShowing
The draft editor while Dana's coding agent shows its work. Use the header
`agentbar: is showing you the draft it just saved`. One paragraph carries `.mark-outline` with
a `.mark-note` in the agent's words, and numbered `.mark-step` marks on two or three other
places. A panel that lists what the agent did (the tools it called, in order, with what each
showed). A second, smaller bar state drawn inside the page as an example: the bar holding
still because the person has unsaved edits, and saying so.

## ShowTheCall
The Approvals screen with a small panel (`.pop`) opened from a button, showing the call a
coding agent would make for that button (`.code dark`), and the answer it would get, such as
`pending_approval` with a link. Beside it, the one pipeline drawn as a row of steps: the page
and the agent call the same route, the same rules run, the same record is written.
