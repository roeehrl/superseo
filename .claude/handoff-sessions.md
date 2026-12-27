# Sessions, helpers and tool state behind docs/HANDOFF.md

Tool-specific material. The agent-neutral handoff is `docs/HANDOFF.md`; read that first.

## Sessions

| Session | Role | Folder | Branch | Transcript |
|---|---|---|---|---|
| `460bd0a2-a74d-4488-a804-c8b3241637ce` | Brainstorm, research, the whole design, mockups, pitch deck and films (2026-12-25 to 12-27) | `/Users/tnt/git/superseo` | `main` | `/Users/tnt/.hopsesh/accounts/claude/de/projects/-Users-tnt-git-superseo/460bd0a2-a74d-4488-a804-c8b3241637ce.jsonl`; a bounded archive of it for reading in pages: `/Users/tnt/.claude/hopsesh/archives/48319caf-3711-48d9-bf2f-ce5590741da0.jsonl` (`hopsesh archive <file> --offset N --limit 10`, or `--search <words>`) |
| Cloud session (id not known here) | Built most of the code with workflows, 2026-12-26 to 12-27, until its machine allowance ran out | `/home/user/superseo` on a cloud machine that is gone | `main-ggwqqo` | Not on this Mac. What survived is the private bundle `/Users/tnt/superseo-handover/handover` (journals of every workflow, scripts, notes) |
| `cc22d9c9-9502-480a-aa6b-6337e04df861` | Took the build over on the Mac, set the machine up, restarted the six streams, wrote this handoff (2026-12-27) | `/Users/tnt/git/superseo` | `main-ggwqqo` | `/Users/tnt/.claude/projects/-Users-tnt-git-superseo/cc22d9c9-9502-480a-aa6b-6337e04df861.jsonl` |

Transcripts are large and may hold private data: they are not copied into the repository. `hopsesh` (installed on this
Mac) can move a session to another coding agent or machine.

## Helpers of the last session

All were in-process workflow engineers. They cannot be resumed from another tool, and none is alive. Their journals:
`/Users/tnt/.claude/projects/-Users-tnt-git-superseo/cc22d9c9-9502-480a-aa6b-6337e04df861/subagents/workflows/<run>/journal.jsonl`
(one `result` line per finished engineer; already extracted to `/Users/tnt/superseo-handover/local/results/`).

| Stream | Run | Script (launchable copy) |
|---|---|---|
| Continuation scripts (authors and checkers) | `wf_37595da7-ae3` | finished |
| Mac parity of the tests | `wf_93c85dd8-623` | finished |
| SearXNG | `wf_a1fec963-4e6` | `superseo-searxng-2.js` |
| Operations closing | `wf_3fc02ec3-3c0` | `superseo-ops-closing-2.js` |
| Job kinds | `wf_be7bfd46-c45` | `superseo-jobs-2.js` |
| Infrastructure | `wf_f298bd46-d7c` | `superseo-infra-2.js` |
| Screens | `wf_966498a9-f4f` | `superseo-screens-2.js` |
| Payment provider | `wf_8caeccf9-f32` | `superseo-nimerpay-2.js` |

The launchable copies are in
`/Users/tnt/.claude/projects/-Users-tnt-git-superseo/cc22d9c9-9502-480a-aa6b-6337e04df861/workflows/scripts/`
(the Workflow tool takes a `scriptPath` only from that folder or the working directory); their sources and generators
are in `/Users/tnt/superseo-handover/local/scripts/`.

**Resuming in the same session** (`cc22d9c9-...`): `Workflow({ scriptPath, resumeFromRunId: "<run>" })` replays every
finished engineer from the cache and runs again each one that the usage limit refused or cut off. An engineer that was
cut off in the middle runs again from its own prompt, which does not say that half of its work is already in the tree:
before resuming, add that sentence to `/Users/tnt/superseo-handover/local/notes/for-<stream>.md`, which every engineer
reads before it starts (rule 8 of the machine rules in each script). Do not edit the prompt of an early call: every
call after an edited one runs again.

**In a new session or another tool:** the runs cannot be resumed. Start new ones from the same scripts, skipping what
`/Users/tnt/superseo-handover/local/RUNS.md` lists as finished, the way the scripts in `local/scripts/` were made from
the cloud session's (`local/BRIEF.md`, "How a continuation script is made"; `local/harness.mjs` proves the skip).

## Why the work stopped

At about 17:25 Israel time on 2026-12-27 every workflow engineer was refused with: "You've hit your monthly spend
limit · your weekly limit resets Jan 1, 2027 at 7pm (Asia/Jerusalem)". Two one-line probe agents started a few
minutes later did answer, so the limit may have been lifted or may apply unevenly; treat it as in force until a small
workflow runs through.

## Artifacts

Two pages in the owner's account: the design canvas "SuperSEO platform design" and the slides "SuperSEO pitch". Their
links are not written in any committed file by the owner's rule; they are in the private
`/Users/tnt/superseo-handover/local/HANDOFF-PRIVATE.md`. Saved copies: `docs/handoff/artifacts/` (see its README).
This session's account could not open either page ("not found"), so they belong to another account of the owner.

To update the canvas after a rebuild: copy `mockups/project/canvas.json` and `mockups/project/*.dc.html` to
`mockups/.publish/` first and send from there (sending straight from `project/` fails when a build rewrites a file
mid-send).

## Memory notes folded into docs/HANDOFF.md

`/Users/tnt/.claude/projects/-Users-tnt-git-superseo/memory/` and
`/Users/tnt/.hopsesh/accounts/claude/de/projects/-Users-tnt-git-superseo/memory/`: legal is out of scope; the look is
original; the platform runs alone; where the canvas and the pitch live. All are in section 2 or 7 of the handoff.

## Skills and connectors used

- The workflow-authoring skill for every orchestration script.
- ElevenLabs for the films' narration: one clip per beat is in `pitch/audio/<film>/`; never generate a clip twice (it
  charges again). `node engine/render.mjs <film> --todo` lists only missing clips. The voice is named in the private file.
- No browser tab or app state was left open.

## Taking over from another tool

Read `docs/HANDOFF.md`, then `CLAUDE.md` (the engineering handbook; plain Markdown despite its name), then the private
folder if you are on the owner's Mac. Everything in `.claude/` is for this tool only and can be ignored.
