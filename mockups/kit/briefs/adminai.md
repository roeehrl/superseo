# Group `adminai`: the platform's intelligence

Folder `mockups/screens/adminai/`. Page `admin`, row `The intelligence`, shell `admin` (night
theme, the admin menu). Read `docs/design/03-agents.md` sections 9 and 10 whole, and
`05-apps.md` section 3.

| name | title | order | nav | crumbs |
|---|---|---|---|---|
| AdminAI | AI: providers and models | 11 | ai | Platform / AI |
| AdminRoutes | AI: tasks and routes | 12 | ai | Platform / AI / Routes |
| AdminEvaluations | AI: evaluations and shadow runs | 13 | ai | Platform / AI / Evaluations |
| AdminInstructions | Instructions and playbooks | 14 | instructions | Platform / Instructions and playbooks |
| AdminKnowledge | Knowledge review | 15 | knowledge | Platform / Knowledge review |
| AdminRulebook | Rulebook | 16 | rulebook | Platform / Rulebook |

Model providers are plug-ins. The first two are Anthropic and Google Gemini. Do not show
model version names: name models by tier ("most capable", "balanced", "fast"). Which model
does which task is tuned over time, so everything here is editable and has a history.

## AdminAI
The providers as cards: the key (write-only: set and rotate), a live check, the tiers it
offers with their prices as editable fields, its budget and allowance. "Add a provider", and
what a provider adapter must supply. Spend by provider as a chart.

## AdminRoutes
Tasks and their routes. A table of tasks (`drafter.write`, `reviewer.check`, `decide.route`,
`decide.judge`, `learner.read`, `listener.score`, `sorter.classify`, `analyst.read`,
`operator.act`), each with how its route is chosen (fixed, by rule, by the decision model),
its ordered pairs of provider and tier (first choice, fallback), its deadline and its retry
rule. The decision model: what it routes, its rules, and how its choices spread over the last
24 hours. One task open for editing. The history of changes.

## AdminEvaluations
The evaluation suites for each task, with scores for each route. A shadow run: the current
route against a candidate on real work, with no effect on what goes out: quality (a judged
score drawn as a sounding with its range), cost, and time. Promote or roll back. The gate.

## AdminInstructions
The platform's base instructions, the six product-type playbooks, and the locked safety
layers. One playbook open (open source and developer tools), with its versions, a diff
between two, and the evaluation that gates the change.

## AdminKnowledge
The queue of what research and learning want to add or retire. Each item with its evidence
and the dates of its sources. Approve, Reject, Roll back. One item open.

## AdminRulebook
Places, routes, text tiers and pacing, each with the date it was last verified. The schedule
for verifying again, and what is due. One change a verification run proposes, as a diff.
