/** Fields that many operations share. A contract file imports them from `../fields.ts`. */
import { z } from 'zod';
import { nextCursorSchema, pageInputSchema } from '../primitives/scalars.ts';

/** The fields of a list operation: `z.strictObject({ ...pageFields, product_id: ... })`. */
export const pageFields = pageInputSchema.shape;

/** The answer of a list operation. */
export function pageOf<Item extends z.ZodType>(item: Item) {
  return z.strictObject({ items: z.array(item), next_cursor: nextCursorSchema });
}

/** Who did something, as the audit row and every screen name them: a person, "via" a client, or an agent. */
export const actorSchema = z.strictObject({
  /** The membership in the main app. Null for a platform agent, and in the admin app. */
  id: z.uuid().nullable(),
  name: z.string(),
  /** The coding agent that acted for the person. */
  via: z.string().nullable(),
});
export type Actor = z.infer<typeof actorSchema>;

/** A reason a person types. */
export const typedReasonSchema = z.string().trim().min(3).max(1000);
