# Group `measure`: numbers and what they taught

Folder `mockups/screens/measure/`. Page `measure`, row `Numbers and what they taught`,
shell `app`.

| name | title | order | nav | mode | crumbs |
|---|---|---|---|---|---|
| Numbers | Numbers | 1 | numbers | | Codonic / Numbers |
| NumberLineage | Where a number comes from | 2 | numbers | | Codonic / Numbers / Lineage |
| Insights | Insights | 3 | insights | | Codonic / Insights |
| Revision | A proposed revision | 4 | insights | | Codonic / Insights / Proposed revision |
| Knowledge | Knowledge | 5 | knowledge | power | Codonic / Knowledge |
| Lessons | The learning ledger | 6 | knowledge | power | Codonic / Knowledge / Learning ledger |

Read `research_notes/analytics_measurement.md` first, and `docs/design/03-agents.md` section 9.

## Numbers
The organization's numbers for the 28-day window. Products against surfaces as a table, every
value with its source and date, and an honest "not connected" where nothing is collected. A
trend chart. The state of the collectors, and which sources expire (GitHub after 14 days,
Apple after 35 days, the Chrome Web Store after 2 months), so they are collected daily. The
rule for small numbers: count mechanisms before rates.

## NumberLineage
One value traced to its origin: 612 installs. The two sources and their parts (388 and 224).
The collector runs that brought them. What was done to them. A sample of the raw rows. How
fresh it is. A row of steps joined by chevrons (a flex row) for the path from the store to the
screen. A log of corrections.

## Insights
What the Analysts noticed, with the evidence. Three new insights as cards: the statement, the
numbers behind it with sources and a small chart, how sure it is and why (the size of the
sample), the mechanism, and the revision it leads to. A filter by product. One honest "too
few numbers to tell" for hopsesh, which counts mechanisms instead: two of three worked.

## Revision
A revision the Analyst proposes to a campaign, as a diff of the campaign's settings and tasks
(`.ins`, `.del`). The reasoning. The expected effect and the risk. Accept, Reject, Discuss.
What will change in the queue if accepted.

## Knowledge
The tactics the platform knows, each with its sources and dates. Filters by surface and by
product type. For each: how strong the evidence is, when it was last verified, and whether
this organization pinned or vetoed it. One tactic open: what it is, when it works, when it
fails, the sources, which plan items use it. One block shown as hidden at the organization's
level ("Hidden at your level: Summaries"), to show how the ceiling looks.

## Lessons
The learning ledger: what the system learned from this organization's results. Each entry:
the date, the lesson, the evidence, its scope (this product, this organization, or proposed
for the platform), its state (applied, waiting for review, rolled back), and what it changed
in the instructions or playbooks. A plain statement of what leaves the organization for
cross-customer learning: nothing that identifies it.
