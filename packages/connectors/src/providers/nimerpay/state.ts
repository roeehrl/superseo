/**
 * The state of a customer at NimerPay: which plan they are on, until when it gives access, and what it gave. It is told
 * whole by the event `customer.state_changed` (./notices.ts) and by the read `customer` (./index.ts), and both go
 * through these schemas. A field that NimerPay adds is no fault, so nothing here is strict.
 */
import { z } from 'zod';
import { inUtc, moment } from '../../core/fields.ts';

/** NimerPay writes a moment with an offset or in UTC, with up to six decimals. Ours has one form. */
export const instant = moment.transform(inUtc);

export const intervalSchema = z.enum(['month', 'year']);

export const subscriptionStates = ['trialing', 'active', 'past_due', 'paused', 'canceled', 'ended'] as const;

export const subscriptionStateSchema = z.object({
  id: z.string().min(1),
  /** The key of the plan in the catalogue, which is the key that the platform has for it. */
  item_key: z.string().min(1),
  /** Null: a free trial, which has no price and ends by itself. */
  interval: intervalSchema.nullable(),
  quantity: z.int(),
  price_id: z.string().nullable(),
  /** `ended`: it ran its fixed number of payments. Access is decided by `access_until`, and never by this. */
  state: z.enum(subscriptionStates),
  access_until: instant.nullable(),
  period_start: instant,
  period_end: instant,
  /** Null: it will not renew. */
  renews_at: instant.nullable(),
  cancel_at_period_end: z.boolean(),
  resumes_at: instant.nullable(),
  ended_at: instant.nullable(),
  ended_reason: z.string().nullable(),
});
export type SubscriptionState = z.output<typeof subscriptionStateSchema>;

export const grantStateSchema = z.object({
  id: z.string().min(1),
  kind: z.string().min(1),
  amount: z.int().nullable(),
  revoked_amount: z.int(),
  /** The fields that the catalogue gives it beside these, such as `plan`. */
  details: z.record(z.string(), z.unknown()),
  expires_at: instant.nullable(),
  issued_at: instant,
  source: z.record(z.string(), z.unknown()),
  /** Null: a person gave it in the console. */
  item_key: z.string().nullable(),
  trial: z.boolean().default(false),
});
export type GrantState = z.output<typeof grantStateSchema>;

const stateParts = {
  /** Our own id of the organization. */
  external_id: z.string().min(1),
  /** Only grows. Of two states of one customer the higher one is the newer. */
  version: z.int(),
  access_until: instant.nullable(),
  /** The plan they have, or the last one they had. Null: they never had one. */
  subscription: subscriptionStateSchema.nullable(),
  /** The active ones, the newest first. */
  grants: z.array(grantStateSchema),
};

export const customerStateSchema = z.object({ customer_id: z.string().min(1), ...stateParts });
export type CustomerState = z.output<typeof customerStateSchema>;

/** What `GET /customers/{id}` answers. There the customer's id is `id`. */
export const customerSchema = z.object({
  id: z.string().min(1),
  ...stateParts,
  /** Fixed by the first payment. */
  seller: z.string().nullable(),
  email: z.string().nullable(),
  payment_methods: z.array(z.object({ status: z.string() })),
});
