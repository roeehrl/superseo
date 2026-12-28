/** `event` of the main registry: The event cursor and webhooks */
import { z } from 'zod';
import { webhookStateSchema } from '../../manifest/machines/webhook.ts';
import { webhookDeliveryStateSchema } from '../../manifest/machines/webhook_delivery.ts';
import { placeholderSchema } from '../../primitives/answer.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { shownOnce } from '../tags.ts';

/** The number of an event. It rises by one with each event of the organization, and it is the cursor. */
export const eventNumberSchema = z.int().min(0);

const eventNameSchema = z
  .string()
  .max(100)
  .regex(/^[a-z][a-z_]*\.([a-z][a-z_]*|\*)$/, {
    error: 'An event such as "approval.approved", or every event of a record: "approval.*"',
  });

/**
 * One event, as the page's stream, `superseo_watch` and a webhook carry it too: ids, names, dates and counts,
 * never content. An event above the observability level has a `placeholder`, and nothing else beside its
 * number, its time and its name.
 */
export const hubEventSchema = z.strictObject({
  number: eventNumberSchema,
  at: timestampSchema,
  /** `record.what_happened`, or the operation where a change has no event of its own. */
  name: z.string(),
  record: z.strictObject({ kind: z.string(), id: z.string() }).nullable(),
  product_id: idSchema.nullable(),
  state_before: z.string().nullable(),
  state_after: z.string().nullable(),
  by: z
    .strictObject({
      kind: z.enum(['person', 'person_agent', 'platform_agent', 'job', 'platform']),
      membership_id: idSchema.nullable(),
      identity_id: idSchema.nullable(),
      login_id: idSchema.nullable(),
      agent_type: z.string().nullable(),
      run_id: idSchema.nullable(),
      job_kind: z.string().nullable(),
    })
    .nullable(),
  operation: z.string().nullable(),
  params: z.record(z.string(), z.unknown()),
  placeholder: placeholderSchema.nullable(),
});

/** One try to deliver one event to one webhook. */
export const webhookDeliverySchema = z.strictObject({
  id: idSchema,
  webhook_id: idSchema,
  /** Both null for a test. The name is also null once the event is past its 14 days. */
  event_number: eventNumberSchema.nullable(),
  event_name: z.string().nullable(),
  is_test: z.boolean(),
  state: webhookDeliveryStateSchema,
  /** 1 to 12. */
  try: z.int(),
  /** Null: the address gave no answer within 10 seconds. */
  response_code: z.int().nullable(),
  duration_ms: z.int(),
  at: timestampSchema,
  /** When it is tried again, while the state is `retrying`. */
  next_try_at: timestampSchema.nullable(),
});

export const webhookSchema = z.strictObject({
  id: idSchema,
  url: z.string(),
  events: z.array(z.string()),
  state: webhookStateSchema,
  /** The secret itself was shown once, when it was made. */
  signing_secret_set_at: timestampSchema.nullable(),
  /** The first failed try since a delivery last arrived. */
  failing_since: timestampSchema.nullable(),
  paused_at: timestampSchema.nullable(),
  /** Who answered the notice of its pause with "Leave it until", and until when. Null: nobody, or it is over. */
  left: z.strictObject({ by: actorSchema.nullable(), until: timestampSchema }).nullable(),
  last_ok_at: timestampSchema.nullable(),
  /** The newest event that arrived. */
  last_event_number: eventNumberSchema.nullable(),
  /** `after` for `event.list`, to read what the address missed, also before it was last resumed. */
  read_missed_after: eventNumberSchema,
  /** The newest try, a test included. */
  last_delivery: webhookDeliverySchema.nullable(),
  /** The tries of the last 7 days, tests left out. */
  last_7_days: z.strictObject({ tries: z.int(), arrived: z.int() }),
  made: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }),
  resumed: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
});

export default mainContracts('event', {
  'event.cursor_get': operation({
    input: z.strictObject({}),
    /** 0 before the first event. */
    output: z.strictObject({ cursor: eventNumberSchema }),
  }),

  'event.list': operation({
    input: z.strictObject({
      /** The number of the last event that was read: `cursor` of the answer before. */
      after: eventNumberSchema,
      limit: z.int().min(1).max(200).default(50),
      /** Only these events. `approval.*` is every event of that record. */
      names: z.array(eventNameSchema).min(1).max(50).optional(),
      /** Only events of these records. */
      records: z
        .array(z.strictObject({ kind: z.string().max(60), id: z.string().max(100) }))
        .min(1)
        .max(50)
        .optional(),
      product_id: idSchema.optional(),
    }),
    output: z.strictObject({
      /** The cursor is older than the 14 days that events are kept. Read the state again, then go on. */
      missed: z.boolean(),
      text: z.string().nullable(),
      /** First to last. */
      events: z.array(hubEventSchema),
      /** `after` of the next call. */
      cursor: eventNumberSchema,
      /** The newest event of the organization. */
      newest: eventNumberSchema,
      /** There is more right now. */
      more: z.boolean(),
    }),
  }),

  'event.webhook_list': operation({
    input: z.strictObject({ ...pageFields, states: z.array(webhookStateSchema).min(1).optional() }),
    output: pageOf(webhookSchema),
    show: { result: { screen: 'Data', params: { part: 'webhooks' } } },
  }),

  'event.webhook_save': operation({
    input: z.strictObject({
      /** The webhook to change. Left out: a new one. */
      webhook_id: idSchema.optional(),
      /** An https address on the public internet. */
      url: z.string().trim().min(1).max(2000),
      /** The whole list. `approval.*` is every event of that record. */
      events: z.array(eventNameSchema).min(1).max(100),
      /** Only for a change: makes a new signing secret, and the one before ends at once. */
      new_secret: z.boolean().default(false),
    }),
    output: z.strictObject({
      webhook: webhookSchema,
      /** The new signing secret. It cannot be read again. */
      signing_secret: shownOnce(z.string()),
    }),
    show: { result: { screen: 'Data', params: { part: 'webhooks' } } },
  }),

  'event.webhook_test': operation({
    /** One that is paused takes a test too, to see whether its address answers again. */
    input: z.strictObject({ webhook_id: idSchema }),
    /** The test is on its way. `event.webhook_delivery_list` with `is_test` says how the address answered. */
    output: z.strictObject({ webhook_id: idSchema, asked_at: timestampSchema }),
    show: { result: { screen: 'Data', params: { part: 'webhooks' } } },
  }),

  'event.webhook_resume': operation({
    input: z.strictObject({ webhook_id: idSchema }),
    output: z.strictObject({
      webhook: webhookSchema,
      /** `after` for `event.list`: what the address missed meanwhile is not sent to it. */
      read_missed_after: eventNumberSchema,
      /** Only events after this number are sent. */
      sends_after: eventNumberSchema,
    }),
    show: { result: { screen: 'Data', params: { part: 'webhooks' } } },
  }),

  'event.webhook_delivery_list': operation({
    input: z.strictObject({
      ...pageFields,
      /** Left out: those of every webhook. */
      webhook_id: idSchema.optional(),
      states: z.array(webhookDeliveryStateSchema).min(1).optional(),
      /** True: only tests. False: only events. */
      is_test: z.boolean().optional(),
      /** The tries of this one event. */
      event_number: eventNumberSchema.optional(),
    }),
    /** One row for each try, newest first. They are kept for 14 days, as the events are. */
    output: pageOf(webhookDeliverySchema),
    show: { result: { screen: 'Data', params: { part: 'webhooks' } } },
  }),

  'event.webhook_remove': operation({
    input: z.strictObject({ webhook_id: idSchema }),
    output: z.strictObject({ webhook_id: idSchema, removed: z.literal(true) }),
    show: { result: { screen: 'Data', params: { part: 'webhooks' } } },
  }),
});
