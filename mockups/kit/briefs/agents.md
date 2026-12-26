# Group `agents`: power mode, agents and control, and the rulebook

Folder `mockups/screens/agents/`. Page `agents`, shell `app`.

| name | title | row | order | nav | mode | crumbs |
|---|---|---|---|---|---|---|
| Agents | Agents: the live map | Power mode: agents and control | 1 | agents | power | Codonic / Agents |
| Runs | Runs | Power mode: agents and control | 2 | runs | power | Codonic / Runs |
| RunDetail | One run, step by step | Power mode: agents and control | 3 | runs | power | Codonic / Runs / 7f3a |
| Instructions | Instructions | Power mode: agents and control | 4 | agents | power | Codonic / Agents / Instructions / Drafter |
| Control | Control | Power mode: agents and control | 5 | agents | power | Codonic / Agents / Control |
| Diagrams | Diagrams | Power mode: agents and control | 6 | agents | power | Codonic / Agents / Diagrams |
| Rulebook | Rulebook | The rulebook | 11 | rulebook | | Codonic / Rulebook |
| VenueDetail | One place and its rules | The rulebook | 12 | rulebook | | Codonic / Rulebook / Hacker News |

Read `docs/design/03-agents.md` whole, `04-connections-and-browser.md` section 4, and
`05-apps.md` sections 2 and 4.

## Agents
The live map of who works for whom: the Orchestrator, the three supervisors, the subagents
running now (`.org` with `.agentcard`). For each: what it is doing, for how long, what it cost
today, and whether it waits for a person. One agent chosen, with its detail: its role, the
operations it may call, the model route of its tasks (provider and tier), a link to its
instructions, its recent runs. Cost today by product. Pause controls. This screen is also
built in the night theme, so use only kit variables for colour.

## Runs
The runs as a table (id, agent, product, what, started, duration, steps, cost, state:
running, waiting, done, failed, stopped at its budget). A strip showing the last two hours as
bars. Filters. This is also where running work is shown.

## RunDetail
One run. Its steps as a `.tree`, with bars and durations: a model call, a tool call (which is
a route call as that agent), a handoff to a subagent, a wait. One step chosen: its inputs and
outputs (`.code`), the operation it called with its effect, the model used (provider and
tier), the cost. "Replay from here with changed inputs" and "Fork". One step that waits for an
approval, with the note that a wait holds no process and can last for days.

## Instructions
The assembled prompt of the Drafter, coloured by layer: platform base, product-type playbook,
organization, product, task. Use soft tints of the kit variables for the layers, with a
legend. One platform block shown as hidden at this organization's level. Editing the
organization's layer. Versions. The test bench: run a version on three saved cases, compare
the outputs, and the evaluation that gates a change.

## Control
The autonomy table: one row per action from the release rule, with the default, the
organization's own setting (it can only tighten), and locked rows that cannot be loosened.
Breakpoints, such as "pause before contacting a new person". Budgets and the cost ledger (by
agent type, provider and tier). Queues and provider quotas. The switches that pause all
outbound work or one product. How much agents show in the page.

## Diagrams
The strategy map for MrFix: audiences, surfaces, places and this week's tasks, shown as
connected columns. Tabs for the other diagrams (flow, relationships, keyword map, community
map). One of them drawn as a chart: the keyword map as bubbles. This screen shows the app's
own diagram viewer, so the drawing may be one `<svg>`.

## Rulebook
The rules of each place, as a table: the network, how it is listened to, the route of an
original post, the route of a reply, the text tier, the pacing, when it was last verified, and
whether the organization overrides it. Use the table in
`docs/design/04-connections-and-browser.md` section 4. The dated changes the planner tracks.

## VenueDetail
Hacker News. Its rules in short. The route for each action and why. The text tier (Brief
only) and why. Pacing. What the account needs. What good looks like there, and what gets
removed. When it was last verified. The organization's override, which an admin can set, with
a plain warning. What we placed here before.
