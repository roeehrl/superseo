/**
 * What a request would send, read by the operation that a yes runs. Each has its own shape in its contract. One that
 * no contract here describes is shown whole, as it is stored, and never left out.
 */

import { releasePayloadSchema } from '@superseo/api-contract/ops/main/approval';
import { planChangeSchema, planEndSchema } from '@superseo/api-contract/ops/main/billing';
import { dataDeletionSchema, organizationDeletionSchema } from '@superseo/api-contract/ops/main/org';
import { notePayloadSchema, sequencePayloadSchema } from '@superseo/api-contract/ops/main/outreach';
import { promptSetPayloadSchema } from '@superseo/api-contract/ops/main/sample';
import {
  experimentStartPayloadSchema,
  experimentStopPayloadSchema,
} from '@superseo/api-contract/ops/main/store';
import { answerPayloadSchema } from '@superseo/api-contract/ops/main/thread';
import type { z } from 'zod';

export type SequencePayload = z.output<typeof sequencePayloadSchema>;
export type PlanPayload = z.output<typeof planChangeSchema>;
export type PlanEndPayload = z.output<typeof planEndSchema>;
export type DeletionPayload =
  z.output<typeof dataDeletionSchema> | z.output<typeof organizationDeletionSchema>;
export type PromptsPayload = z.output<typeof promptSetPayloadSchema>;
export type StartPayload = z.output<typeof experimentStartPayloadSchema>;
export type StopPayload = z.output<typeof experimentStopPayloadSchema>;

export interface TextPayload {
  readonly kind: 'text';
  /** Of an email: who it is from and to. */
  readonly from: { readonly name: string; readonly address: string } | null;
  readonly to: { readonly name: string; readonly address: string } | null;
  readonly subject: string | null;
  readonly text: string | null;
  /** One value for each field of the place. */
  readonly fields: readonly (readonly [name: string, value: string])[];
  /** Files as they were and as they would be. */
  readonly files: readonly {
    readonly path: string;
    readonly before: string | null;
    readonly after: string | null;
  }[];
  /** The changes that have another shape, as they are stored. */
  readonly changes: readonly unknown[];
  readonly answers_url: string | null;
  readonly link: string | null;
  readonly images: number;
}

export type Payload =
  | TextPayload
  | ({ readonly kind: 'sequence' } & SequencePayload)
  | ({ readonly kind: 'plan' } & PlanPayload)
  | ({ readonly kind: 'plan_end' } & PlanEndPayload)
  | ({ readonly kind: 'deletion' } & DeletionPayload)
  | ({ readonly kind: 'prompts' } & PromptsPayload)
  | ({ readonly kind: 'start' } & StartPayload)
  | ({ readonly kind: 'stop' } & StopPayload)
  | { readonly kind: 'other'; readonly stored: Readonly<Record<string, unknown>> };

const said = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value));

const isFile = (one: unknown): one is { path: string; before?: string | null; after?: string | null } =>
  typeof one === 'object' &&
  one !== null &&
  typeof (one as { path?: unknown }).path === 'string' &&
  ['before', 'after'].every((side) => {
    const value = (one as Record<string, unknown>)[side];
    return value === undefined || value === null || typeof value === 'string';
  });

const text = (more: Partial<TextPayload>): TextPayload => ({
  kind: 'text',
  from: null,
  to: null,
  subject: null,
  text: null,
  fields: [],
  files: [],
  changes: [],
  answers_url: null,
  link: null,
  images: 0,
  ...more,
});

const email = (sent: {
  mailbox: { address: string; sender_name: string };
  person: { name: string };
  to: string;
  subject: string;
  body: string;
}) =>
  text({
    from: { name: sent.mailbox.sender_name, address: sent.mailbox.address },
    to: { name: sent.person.name, address: sent.to },
    subject: sent.subject,
    text: sent.body,
  });

type Reader = (stored: unknown) => Payload | null;

const reader =
  <Schema extends z.ZodType>(schema: Schema, show: (value: z.output<Schema>) => Payload): Reader =>
  (stored) => {
    const read = schema.safeParse(stored);
    return read.success ? show(read.data) : null;
  };

const readers: Readonly<Record<string, readonly Reader[]>> = {
  'approval.request': [
    reader(releasePayloadSchema, (sent) => {
      const changes = sent.change_set ?? [];
      return text({
        subject: sent.title,
        text: sent.text,
        fields: Object.entries(sent.fields ?? {}).map(([name, value]) => [name, said(value)] as const),
        files: changes
          .filter(isFile)
          .map(({ path, before = null, after = null }) => ({ path, before, after })),
        changes: changes.filter((one) => !isFile(one)),
        answers_url: sent.answers_url,
        link: sent.link?.url ?? null,
        images: sent.images.length,
      });
    }),
  ],
  'thread.reply_send': [reader(answerPayloadSchema, email)],
  'outreach.note_send': [reader(notePayloadSchema, email)],
  'outreach.sequence_start': [
    reader(sequencePayloadSchema, (sent) => ({ kind: 'sequence', ...sent }) as const),
  ],
  'billing.plan_change': [reader(planChangeSchema, (sent) => ({ kind: 'plan', ...sent }) as const)],
  'billing.cancel': [reader(planEndSchema, (sent) => ({ kind: 'plan_end', ...sent }) as const)],
  'org.data_delete': [reader(dataDeletionSchema, (sent) => ({ kind: 'deletion', ...sent }) as const)],
  'org.delete': [reader(organizationDeletionSchema, (sent) => ({ kind: 'deletion', ...sent }) as const)],
  'sample.set_release': [reader(promptSetPayloadSchema, (sent) => ({ kind: 'prompts', ...sent }) as const)],
  'store.experiment_start': [
    reader(experimentStartPayloadSchema, (sent) => ({ kind: 'start', ...sent }) as const),
  ],
  'store.experiment_stop': [
    reader(experimentStopPayloadSchema, (sent) => ({ kind: 'stop', ...sent }) as const),
  ],
};

export function readPayload(operation: string, stored: Readonly<Record<string, unknown>>): Payload {
  for (const read of readers[operation] ?? []) {
    const shown = read(stored);
    if (shown !== null) return shown;
  }
  return { kind: 'other', stored };
}

/** The first person of a sequence, and each email as that person gets it, with the days before it. */
export function firstOf(sequence: SequencePayload) {
  const [first] = sequence.messages;
  if (first === undefined) return null;
  return {
    to: first.to,
    name: sequence.people.find(({ address }) => address === first.to)?.name ?? null,
    emails: sequence.messages
      .filter(({ enrollment_id }) => enrollment_id === first.enrollment_id)
      .map((message) => ({
        ...message,
        wait_days: sequence.steps.find(({ position }) => position === message.position)?.wait_days ?? 0,
      })),
  };
}
