/**
 * The values kept in `org_settings.autonomy` and `org_settings.breakpoints`. `settings.autonomy_set` and
 * `settings.breakpoint_set` write them, and the autonomy step reads them. Chapter 23 section 15.
 */
import { z } from 'zod';
import { idSchema, microsSchema, timestampSchema } from '../primitives/scalars.ts';

/**
 * One tightened row, as `{"paid_collection": {"value": "wait", "over_micros": 5000000, ...}}`. A row that is
 * not there has its default.
 */
export const autonomySettingSchema = z.strictObject({
  /** It waits for a person. For `queue_found_conversation` and `research_and_drafts` a person starts it. */
  value: z.literal('wait'),
  /** Only `paid_collection`: it waits above this amount. Without it, always. */
  over_micros: microsSchema.positive().optional(),
  /** Only `signed_in_read`: the accounts it holds for. Without it, all of them. */
  account_ids: z.array(idSchema).min(1).optional(),
  set_by: idSchema.nullable(),
  set_at: timestampSchema,
});
export type AutonomySetting = z.infer<typeof autonomySettingSchema>;

/** One breakpoint that is on, as `{"spend_over": {"amount_micros": 2000000, ...}}`. */
export const breakpointSettingSchema = z.strictObject({
  amount_micros: microsSchema.positive().optional(),
  set_by: idSchema.nullable(),
  set_at: timestampSchema,
});
export type BreakpointSetting = z.infer<typeof breakpointSettingSchema>;

/**
 * How long each kind is kept while the organization has set nothing, which is also the longest it can set.
 * Chapter 02 section 5, chapter 27 sections 11 and 15 (13 months, 30 days), and `Data` for run content.
 */
export const keptKinds = [
  { key: 'raw_files', name: 'Raw files of collected numbers', platform_days: 396 },
  { key: 'recordings', name: 'Browser recordings', platform_days: 30 },
  { key: 'run_content', name: 'What went into runs and came out', platform_days: 90 },
] as const satisfies readonly { key: string; name: string; platform_days: number }[];
export const keptKindSchema = z.enum(keptKinds.map((kind) => kind.key));
export type KeptKind = z.infer<typeof keptKindSchema>;

/**
 * The platform's trademark list: the value of the row `trademarks` of `platform_settings`. Chapter 23
 * section 5. An organization cannot change it.
 */
export const trademarksKey = 'trademarks';
export const trademarkSchema = z.strictObject({
  mark: z.string(),
  /** How its owner writes it. */
  spelling: z.string(),
  /** Where it may not be used, in words: "the keyword field of a store". */
  not_in: z.array(z.string()),
});
export type Trademark = z.infer<typeof trademarkSchema>;
