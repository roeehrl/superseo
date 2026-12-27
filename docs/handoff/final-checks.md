# Checks on the final tree of the handoff

Run on 2026-12-27 after every engineer was stopped, on the tree of the last checkpoint of `main-ggwqqo`, on the
owner's Mac (macOS, so the broker's tests that need the Linux jail are skipped). Type checks ran eight at
a time, tests two packages at a time. A red check here is expected in two places: the billing files between the
waves of the payment stream, and the files of the units that were cut off in the middle (docs/HANDOFF.md, 4.3).

## Lint

- Biome (`pnpm exec biome check .`): 5 errors.
  - `services/api/src/domain/instructions/shared-record.ts`
  - `services/api/src/domain/venues/index.ts`
  - `services/api/test/routes/admin/venue/changes.test.ts`
  - `services/api/test/routes/main/task.test.ts`
  - `services/worker/test/research_rulebook.test.ts`
- Conventions (`node scripts/check-conventions.ts`): exit 0.

## Type checks

| Package | Result | Errors | Files with errors |
|---|---|---|---|
| `admin` | RED | 15 | `../../services/api/src/domain/controls/paid-plan.ts` (6), `../../services/api/src/domain/controls/plans.ts` (3), `../../services/api/src/routes/admin/plan.ts` (3), `../../services/api/src/routes/main/billing.ts` (2), `../../services/api/src/domain/people/customers.ts` (1) |
| `agents` | green | 0 |  |
| `api-client` | green | 0 |  |
| `api-contract` | green | 0 |  |
| `api` | RED | 34 | `test/routes/admin/plan.test.ts` (8), `src/domain/controls/paid-plan.ts` (6), `test/routes/main/billing.test.ts` (5), `test/routes/main/lesson.test.ts` (4), `src/domain/controls/plans.ts` (3), `src/routes/admin/plan.ts` (3), `src/routes/main/billing.ts` (2), `src/domain/people/customers.ts` (1), `test/routes/admin/customer.test.ts` (1), `test/routes/admin/venue/changes.test.ts` (1) |
| `app` | RED | 38 | `src/screens/daily/StandingApprovals/StandingApprovals.test.tsx` (13), `src/screens/daily/ApprovalDetail/parts/shown.tsx` (4), `src/screens/daily/WeeklyReview/parts/out.tsx` (4), `src/screens/phone/PhoneApproval/parts/whole.tsx` (4), `src/screens/daily/WeeklyReview/WeeklyReview.test.tsx` (3), `src/screens/daily/Calendar/Calendar.test.tsx` (2), `src/screens/daily/Main/Main.test.tsx` (2), `src/screens/daily/ApprovalDetail/ApprovalDetail.test.tsx` (1), `src/screens/daily/Approvals/Approvals.test.tsx` (1), `src/screens/daily/StandingApprovalDetail/StandingApprovalDetail.test.tsx` (1), `src/screens/daily/StandingApprovals/samples.ts` (1), `src/screens/phone/PhoneToday/sample.ts` (1) and 1 more files |
| `broker` | RED | 15 | `../api/src/domain/controls/paid-plan.ts` (6), `../api/src/domain/controls/plans.ts` (3), `../api/src/routes/admin/plan.ts` (3), `../api/src/routes/main/billing.ts` (2), `../api/src/domain/people/customers.ts` (1) |
| `browser-protocol` | green | 0 |  |
| `connectors` | green | 0 |  |
| `db` | RED | 15 | `../api/src/domain/controls/paid-plan.ts` (6), `../api/src/domain/controls/plans.ts` (3), `../api/src/routes/admin/plan.ts` (3), `../api/src/routes/main/billing.ts` (2), `../api/src/domain/people/customers.ts` (1) |
| `guardrails` | green | 0 |  |
| `i18n` | green | 0 |  |
| `llm` | green | 0 |  |
| `mcp` | green | 0 |  |
| `screens` | green | 0 |  |
| `sealing` | green | 0 |  |
| `testing` | green | 0 |  |
| `ui` | green | 0 |  |
| `worker` | RED | 17 | `../api/src/domain/controls/paid-plan.ts` (6), `../api/src/domain/controls/plans.ts` (3), `../api/src/routes/admin/plan.ts` (3), `../api/src/routes/main/billing.ts` (2), `../api/src/domain/people/customers.ts` (1), `src/sequence_mail_jobs/place.ts` (1), `test/platform_upkeep_billing.test.ts` (1) |

Paths are relative to the package folder.

## Tests

| Package | Result | Test files | Tests | Time |
|---|---|---|---|---|
| `admin` | green | 7 passed (7) | 208 passed (208) | 16 s |
| `agents` | green | 23 passed (23) | 322 passed (322) | 62 s |
| `api-client` | green | 1 passed (1) | 7 passed (7) | 2 s |
| `api-contract` | RED | 1 failed, 7 passed (8) | 6 failed, 3469 passed (3475) | 3 s |
| `api` | RED | 7 failed, 239 passed (246) | 101 failed, 10034 passed, 18 skipped (10153) | 268 s |
| `app` | RED | 10 failed, 16 passed (26) | 374 failed, 560 passed (934) | 24 s |
| `broker` | green | 5 passed, 6 skipped (11) | 41 passed, 105 skipped (146) | 25 s |
| `browser-protocol` | green | 1 passed (1) | 22 passed (22) | 1 s |
| `connectors` | RED | 1 failed, 41 passed (42) | 1 failed, 4009 passed, 1 skipped (4011) | 21 s |
| `db` | green | 17 passed (17) | 1423 passed (1423) | 27 s |
| `guardrails` | green | 7 passed (7) | 561 passed (561) | 10 s |
| `i18n` | green | 6 passed (6) | 40 passed (40) | 6 s |
| `llm` | green | 4 passed (4) | 146 passed (146) | 7 s |
| `mcp` | green | 7 passed (7) | 101 passed (101) | 1 s |
| `screens` | green | 26 passed (26) | 377 passed (377) | 69 s |
| `sealing` | green | 1 passed (1) | 10 passed (10) | 1 s |
| `testing` | green | 15 passed (15) | 102 passed (102) | 12 s |
| `ui` | green | 15 passed (15) | 366 passed (366) | 15 s |
| `worker` | RED | 8 failed, 89 passed (97) | 25 failed, 1442 passed, 20 skipped (1487) | 241 s |

### Failing test files

**`api-contract`**

- `test/ops.test.ts`

**`api`**

- `src/auth/test/access.test.ts`
- `test/routes/admin/customer.test.ts`
- `test/routes/admin/plan.test.ts`
- `test/routes/admin/venue/changes.test.ts`
- `test/routes/main/billing.test.ts`
- `test/routes/main/outreach/release.test.ts`
- `test/sample-world.test.ts`

**`app`**

- `src/screens/daily/ApprovalDetail/ApprovalDetail.test.tsx`
- `src/screens/daily/Approvals/Approvals.test.tsx`
- `src/screens/daily/Calendar/Calendar.test.tsx`
- `src/screens/daily/Main/Main.test.tsx`
- `src/screens/daily/StandingApprovalDetail/StandingApprovalDetail.test.tsx`
- `src/screens/daily/StandingApprovals/StandingApprovals.test.tsx`
- `src/screens/daily/WeeklyReview/WeeklyReview.test.tsx`
- `src/screens/phone/PhoneStatus/PhoneStatus.test.tsx`
- `src/screens/phone/PhoneToday/PhoneToday.test.tsx`
- `src/screens/setup/Connections/Connections.test.tsx`

**`connectors`**

- `test/consistency.test.ts`

**`worker`**

- `test/frame-agents.test.ts`
- `test/frame-sending.test.ts`
- `test/platform_upkeep_billing.test.ts`
- `test/platform_upkeep_connectors.test.ts`
- `test/platform_upkeep_deletion.test.ts`
- `test/research_rulebook.test.ts`
- `test/sequence_mail.test.ts`
- `test/site_indexnow.test.ts`

How to repeat: `source /Users/tnt/superseo-handover/env.sh`, then `pnpm --filter @superseo/<package> typecheck`
and `pnpm --filter @superseo/<package> test`, one package at a time. The raw output of this run is in the private
folder, `local/final/`.
