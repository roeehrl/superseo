/** A mail as the adapter of Gmail reads it: `packages/connectors/src/providers/gmail/message.ts`. */
import { z } from 'zod';

const addressShape = z.object({ name: z.string().nullable().catch(null), address: z.string() });

const reportShape = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('delivery'),
    recipients: z
      .array(
        z.object({
          address: z.string().nullable(),
          outcome: z.enum(['hard', 'soft', 'policy_block', 'failed', 'delivered']),
          is_final: z.boolean(),
          status: z.string().nullable(),
          names_spam: z.boolean(),
        }),
      )
      .min(1),
  }),
  z.object({ kind: z.literal('feedback'), type: z.string(), address: z.string().nullable() }),
]);

export const mailShape = z.object({
  id: z.string().min(1),
  thread_id: z.string().min(1),
  direction: z.enum(['inbound', 'outbound']),
  from: addressShape.nullable(),
  happened_at: z.coerce.date(),
  headers: z.record(z.string(), z.string()),
  text: z.string(),
  report: reportShape.nullable(),
});
export type IncomingMail = z.output<typeof mailShape>;
export type MailReport = z.output<typeof reportShape>;

export const pointShape = z.object({ history_id: z.string().min(1) });
const newMailShape = z.object({
  id: z.string(),
  thread_id: z.string(),
  direction: z.enum(['inbound', 'outbound']),
});
export type NewMail = z.output<typeof newMailShape>;
export const changesShape = z.object({
  is_expired: z.boolean(),
  is_complete: z.boolean(),
  history_id: z.string().nullable(),
  messages: z.array(newMailShape),
});
export const receivedShape = z.object({
  messages: z.array(newMailShape),
  next_cursor: z.string().nullable(),
});
export const headersShape = z.object({
  messages: z.array(z.object({ id: z.string(), answers: z.array(z.string()) })),
});
export const messageShape = z.object({ message: mailShape.nullable() });
export const threadShape = z.object({ messages: z.array(mailShape), is_complete: z.boolean() });
export const watchShape = z.object({ expires_at: z.coerce.date() });
