# 05 — Observability

Power-user mode, and how much of the platform's own material each organization may see. Status
labels are explained in [00-overview.md](00-overview.md).

## 1. Power-user mode  (Owner)

The system is also oriented to power users. When power-user mode is on, it can and should give
as much observability and visibility as possible. The owner named:

- seeing the AI's instructions and prompts, and refining them;
- seeing the AIs work together;
- an execution log in a nice UI;
- graph-like and diagram-like visualizations;
- "and much, much more". The owner asked for further suggestions (§5).

## 2. Observability of what was learned  (Owner)

The owner wants full observability of what the platform has learned as well.

**Proposed** shape:

- Every learned item shows its evidence, its confidence, its revision history, where it is
  applied and what changed since.
- A user can trace from an action back to the lesson behind it, and from a lesson forward to
  the actions and results.
- In the super admin app the owner sees all learning across the platform, including how many
  campaigns support each lesson and which instruction changed as a result, with approve, reject
  and rollback.

## 3. Observability levels per organization  (Decided)

Showing full prompts exposes the platform's playbooks to customers, and so to competitors. The
owner's decision: **the super admin defines different levels of observability, or opaqueness,
per organization.**

Before this decision the suggestion had been to show everything to everyone, on the argument
that the advantage sits in the learned results more than in the prompt text. The decision
replaces that.

### 3.1 How the levels would work  (Proposed)

- **Two controls.** The super admin sets a ceiling per organization. Power-user mode is the
  user's own switch inside that ceiling.
- **What the ceiling covers.** Only material the platform owns: its base instructions, the
  product-type playbooks, the shared knowledge base, and what the platform has learned across
  customers. An organization's own instructions, briefs, results and learning are always fully
  visible to it.

Four preset levels, with a per-subject override for fine control:

| Level | The organization sees |
|---|---|
| Outcomes | What the agents did and why, in plain language, with evidence and results |
| Summaries | Plus the run timeline with tool calls and outputs, and the platform's instructions and playbooks as plain-language summaries |
| Read | Plus the full text of the platform's instructions, playbooks and shared knowledge, read-only |
| Full | Everything, including the platform's learning ledger, evaluation results and model routing |

The owner's own organization runs at Full. The default for a new organization can follow its
plan.

### 3.2 Consequences to build in  (Proposed)

- **Enforced in the operations layer.** The same level applies to the GUI, the MCP connector,
  exports, the query console and chat, not only to the screen.
- **Gaps are visible.** A hidden block appears as a labelled placeholder, so a trace still
  reads coherently and nothing is silently left out.
- **Recording never changes.** The level governs only what is shown, so raising it later
  reveals the full history.

### 3.3 Limits  (Proposed)

- **Opaqueness is a deterrent, not a vault.** A determined customer can coax parts of a hidden
  prompt out of an agent through chat. Leak checks on agent output would help, and would not be
  perfect.
- **Other customers' data stays aggregated at every level.** Lessons learned from other
  customers are never shown with their campaigns, numbers or name.

## 4. Three rules for power-user mode  (Proposed)

- **Always recorded, optionally shown.** Everything is traced whether the mode is on or off, so
  switching it on later shows the full history. In simple mode every card has a "show work"
  link into the same trace.
- **Parity holds here too.** Anything a user can see or tune in the UI is an operation their
  coding agent can reach over MCP.
- **Safety layers are visible but locked.** A user can read the release rule, the never-say
  list and the legal checks, and cannot edit them away.

## 5. Suggested power-user features  (Proposed)

### Watch the agents work

| Feature | What it shows |
|---|---|
| Live agent map | The orchestrator, each product's supervisor and their subagents as a live graph. Each node shows what it is doing, whether it is waiting on the user, and what it has cost |
| Run timeline | Every run as a tree of steps (model calls, searches, tool calls, handoffs) with time and cost per step. Opening a step shows exactly what went in and what came out, including the brief one agent gave another |
| Replay and fork | Step through a past run, or rerun it from any step with changed inputs |
| Live browser view | Watch an agent's browser session as it happens, take it over, or replay its recording ([08-browser-control.md](08-browser-control.md)) |

### See and refine the instructions

| Feature | What it does |
|---|---|
| Assembled prompt | The exact text an agent received, coloured by layer: platform rules, product-type playbook, the organization's instructions, product brief, campaign brief, knowledge it pulled in |
| Layered editing | Change instructions for the whole organization, one product, one campaign or one agent role |
| Versions | Every change is a diff with its author (the user, their coding agent or the system) and a one-click rollback |
| Test bench | Run a changed instruction against saved past cases and compare the outputs side by side before applying it |
| Own agents and tools | Define a new subagent role, or plug in the organization's own MCP server as a data source, such as a product's metrics server |

### See why it decided

| Feature | What it shows |
|---|---|
| Decision records | Each plan item carries its reasoning, dated evidence, rejected alternatives and confidence. The user can dispute one and the agent has to revise, as in the owner's Kolframe product |
| Knowledge browser | The tactics the platform believes, their sources, and when each was last verified. The user can pin or veto a tactic |
| Learning ledger | Every change the system makes to its own knowledge or prompts appears as a proposal with a diff and the evidence. The user chooses between reviewing and auto-accepting |
| Guardrail trace | Which checks ran on a draft and what they flagged |

### Diagrams

| Feature | What it shows |
|---|---|
| Strategy map | From product through audiences, campaigns and channels to actions and results |
| Flow diagram | Impressions through to installs, stars or leads, per channel |
| Relationship graph | People, communities, threads and products |
| Keyword and community maps | Where the product stands and where the openings are |

### Control

| Feature | What it does |
|---|---|
| Breakpoints | Pause before chosen actions, such as contacting a new person or spending over a set amount |
| Autonomy table | For each type of action, whether the system suggests, stages, or acts within limits |
| Cost ledger | Budgets per product, campaign and agent, down to cost per install or lead |
| Queues and quotas | Scheduled jobs, retries, failures, and how much of each provider's API allowance is used |
| Access log | Which agent read which repository file or email, and when |

### Data and power tools

| Feature | What it does |
|---|---|
| Lineage | Click any number to see its source, fetch time, raw response and known gaps |
| Query console and export | Read-only queries over the organization's own data, webhooks, and trace export to the organization's own monitoring |
| Quality metrics | How much the user rewrites drafts, how often proposals are accepted, and regressions after a prompt change |
| Command palette | Every operation from the keyboard, with each button showing its equivalent MCP call |

Graph and diagram views are for wide screens. The phone gets a condensed live status with
approvals and alerts.
