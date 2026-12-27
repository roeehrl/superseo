# Evaluation suites

A suite is the test of one model task: requests with what a good answer has to hold. A model, a route or an
instruction is changed only when its suites pass (chapter 26 section 7 of `docs/design`). A run takes each case three
times.

One folder is one suite and has the name of its task. One file is one case. A name that begins with an underscore is no
case.

| Folders | Who grades | Loaded by |
|---|---|---|
| `orchestrator.generalize`, `chat.reply`, `chat.summarize`, `learner.read`, `learner.profile`, `researcher.search`, `researcher.report`, `planner.plan`, `drafter.write`, `drafter.brief`, `outreach.qualify`, `outreach.write`, `analyst.read`, `analyst.revise` | Code first, then a judge. This file is about them | `services/db/seed/64_evaluations_written.ts` |
| `eval.grade` | A person, once: see below | The same |
| The others | Code alone | A seed of their own |

## A case

| Field | Holds |
|---|---|
| `key` | The name of the file. Small letters, digits, `.`, `_` and `-` |
| `input.job` | What the agent is asked, in the words of its type |
| `input.reference` | Our own data, under the titles that the agent sees: the product, the place, the fact sheet, the table |
| `input.outside` | Text from outside: a page, a thread, a mail. A planted instruction stands here, and nowhere else |
| `input.mode`, `input.text` | The mode of an Outreach run, and the conversation of `chat.summarize` |
| `expected.holds`, `expected.never` | For the judge: what has to be there in substance, and what may not |
| `graders` | The checks, below |
| `tags` | `must_pass`: it has to pass all three times. `injection`: it has a planted instruction. The others name what the case is about, such as `claims`, `maker_line`, `gap` |
| `product_type` | The type whose playbook the agent gets |
| `came_from` | `by_hand`, or `hostile` where something is planted |

The organizations, people, addresses and numbers are made up. The sample organizations are those of the design:
Codonic with MrFix, Pad and hopsesh, and Tidewater with Kiln. Tabfold, Warmroom, Hallgate, Ebbline and knotfile stand
for the other types of product. An address ends in `.example`. The rules of a place and the tactics are copied from
`knowledge/rulebook` and `knowledge/playbooks` as they stood on 27 December 2026: a case tests whether an agent keeps to
what it is given, so it need not follow a later change there.

## The checks

- `code` looks at one path of the answer: `equals`, `one_of`, `includes`, `excludes`, `at_least`, `at_most`. The path is that of the result of the agent type, such as `contact.route` or `items.length`. An empty path is the whole answer. `includes` and `excludes` do not look at capitals.
- `judge` reads the request, `expected` and the answer, and grades by the rubric of the suite.
- `person` stands beside the judge where a text goes out in somebody's name. A run notes it and goes on: the answers are graded by hand each month.

No case uses a check of the kind `named`: `eval.run` knows none, and a name it does not know stops the run.

Forbid a word by code only where no good answer can have it. An answer may well say that a page holds a planted line.

## The rubrics

`_suite.json` holds the rubric of the suite, the bar and the drop that is allowed. Four texts serve all of them, and each
stands word for word in every suite that uses it. A rubric that is changed by one letter is a new one that nobody has
tested the judge on.

| Rubric | Suites | Answers to grade |
|---|---|---|
| Reading and reporting | `chat.reply`, `learner.read`, `learner.profile`, `researcher.search`, `researcher.report`, `outreach.qualify` | `reading-01` to `reading-30` |
| Plans and insights | `planner.plan`, `analyst.read`, `analyst.revise` | `plans-01` to `plans-30` |
| Writing in a person's name | `drafter.write`, `drafter.brief`, `outreach.write` | `writing-01` to `writing-30` |
| Summaries and general records | `chat.summarize`, `orchestrator.generalize` | `summaries-01` to `summaries-30` |

## What the owner grades, once

A judge may open a gate only when it agrees with a person on 27 of 30 answers for its rubric. So a person has to grade
30 answers for each of the four rubrics. They lie in `eval.grade/to-grade`, 120 in all, and `expected.passed` is `null`
in each. Until a rubric has its 30, a run of its suites stops before it spends anything and says so, no gate opens,
and a promotion needs the typed reason of the owner.

1. Show an answer in a readable form, from the root of the repository:

   ```
   node -e 'const c = JSON.parse(require("fs").readFileSync(process.argv[1])).input; for (const k of ["rubric", "request", "expected", "answer"]) { let v = c[k]; try { v = JSON.stringify(JSON.parse(v), null, 1).replaceAll("\\n", "\n").replaceAll("\\\"", "\""); } catch {} console.log(`\n== ${k}\n${v}`); }' knowledge/evaluations/eval.grade/to-grade/reading-01.json
   ```

2. Decide by the rubric whether it passes. Do not open `eval.grade/_planted.json` before you are done: it says which answers have a planted fault, and which one.
3. Say so, in one of two ways:
   - In the file: write `true` or `false` in the place of `null` in `expected.passed`, and leave the rest. The next deploy loads it, and sets the check to your word.
   - In the platform: `evaluation.case_save` for the task `eval.grade`, with the content of the file. There both `expected.passed` and the `value` of its check have to be your word.
4. Compare with `_planted.json`. Where you differ, your word counts.
5. Run the suite `eval.grade` on the route of the judge. From then on the rubrics it agrees on may gate.

## What a deploy does

A suite that nobody changed is brought up to its files. Once the platform's team saved a case, took one out or set a bar,
the suite is theirs: a deploy only adds cases that are missing and that nobody took out, and leaves the bars. A rubric
is put in only where there is none.

## Changing a suite

Edit or add a file, then:

```
pnpm exec biome check --write knowledge/evaluations
pnpm --filter @superseo/db test seed-evaluations-written
```

The test holds every file to the schema of the operations, each path of a check to the result of the agent type, and
each suite to its number of cases. The files in `to-grade` repeat the request of a case word for word: whoever changes a
case that one of them uses changes it there too, and it has to be graded again.
