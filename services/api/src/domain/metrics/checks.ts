/** Mechanism checks: whether an action did what it must do first. Chapter 15 section 11.2. */
import type { Wire } from '@superseo/api-contract/ops';
import type { MechanismCheck } from '@superseo/api-contract/ops/main/metric';
import type { MechanismChecks } from '@superseo/db';
import type { Selectable } from 'kysely';
import { z } from 'zod';

export const showChecks = (rows: readonly Selectable<MechanismChecks>[]): Wire<MechanismCheck>[] =>
  rows.map((row) => ({
    id: row.id,
    product_id: row.product_id,
    task_id: row.task_id,
    placement_id: row.placement_id,
    check: row.check_key,
    description: row.description,
    due_by: row.due_by,
    result: row.result as MechanismCheck['result'],
    checked_at: row.checked_at,
    evidence: z.array(z.unknown()).parse(row.evidence) as Wire<MechanismCheck['evidence']>,
  }));
