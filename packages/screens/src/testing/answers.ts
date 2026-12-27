/**
 * What the server answers in a test. An answer goes through the real contract before the page gets it, so one that
 * the server could not give fails the test and not the page.
 */
import type { Answer, RefusalReason } from '@superseo/api-contract/primitives';
import { fixedId } from '@superseo/testing/ids';
import type { AnyOperation, DataOf, InputOf, Server } from '../define/types.ts';

/** A sample is written once and changed by nobody. */
type Frozen<Value> = Value extends readonly (infer Item)[]
  ? readonly Frozen<Item>[]
  : Value extends object
    ? { readonly [Name in keyof Value]: Frozen<Value[Name]> }
    : Value;

type Ok<Data> = Omit<Extract<Answer<unknown>, { status: 'ok' }>, 'data'> & { readonly data: Data };
type Refused = Extract<Answer<unknown>, { status: 'refused' }>;

export const ok = <const Data>(data: Data, more: Omit<Ok<Data>, 'status' | 'data'> = {}): Ok<Data> =>
  ({ status: 'ok', data, ...more }) as Ok<Data>;

export const refused = (
  reason: RefusalReason,
  text: string,
  more: { needs?: string; field?: string; screen?: string; link?: string; retry_at?: string } = {},
): Refused => {
  const { needs, field, ...next } = more;
  return {
    status: 'refused',
    refusal: {
      reason,
      ...(needs === undefined ? {} : { needs }),
      ...(field === undefined ? {} : { field }),
      next: { text, ...next },
    },
  };
};

/** What a `DANGER` operation answers before it was confirmed. */
export const needsConfirm = (
  what: string,
  cost_micros?: number,
): Extract<Answer<unknown>, { status: 'needs_confirm' }> => ({
  status: 'needs_confirm',
  would: { what, ...(cost_micros === undefined ? {} : { cost_micros }) },
});

const link = (path: string) => `https://app.superseo.test${path}`;

/** What a `person` line answers, two days before the request expires. */
export const waits = (
  id = fixedId('approval', 'sample'),
): Extract<Answer<unknown>, { status: 'pending_approval' }> => ({
  status: 'pending_approval',
  approval: {
    id,
    state: 'pending',
    fingerprint: 'sha256:5f1d',
    expires_at: '2027-01-14T09:00:00.000Z',
    link: link(`/approvals/${id}`),
  },
});

/** What it answers where a standing approval lets it go, an hour from now. */
export const released = (
  standing = fixedId('standing_approval', 'sample'),
): Omit<Extract<Answer<unknown>, { status: 'released' }>, 'data'> => ({
  status: 'released',
  released_under: {
    standing_approval_id: standing,
    approval_id: fixedId('approval', 'released'),
    fingerprint: 'sha256:5f1d',
    leaves_at: '2027-01-12T10:00:00.000Z',
    link: link(`/standing/${standing}`),
  },
});

/** The server is not reached. */
export const away = { away: true } as const;
/** The server failed, and answered nothing. */
export const broken = { broken: true } as const;
/** The answer does not come yet, so a page shows what it shows while it waits. `api.answer` ends the wait. */
export const stuck = { stuck: true } as const;

export interface CallMade<Input = unknown> {
  readonly operation: string;
  readonly input: Input;
  /** Null for a reading. */
  readonly key: string | null;
  readonly confirm: boolean;
  /** Whether the call said that no person caused it. */
  readonly background: boolean;
}

export type Reply<Data> =
  | Ok<Frozen<Data>>
  | Exclude<Answer<unknown>, { status: 'ok' | 'released' }>
  | (Omit<Extract<Answer<unknown>, { status: 'released' }>, 'data'> & { readonly data?: Frozen<Data> })
  | typeof away
  | typeof broken
  | typeof stuck;
export type Script<Data, Input> =
  | Reply<Data>
  /** One for each call, the last one for all that follow. */
  | readonly Reply<Data>[]
  | ((input: Input, call: CallMade<Input>) => Reply<Data> | Promise<Reply<Data>>);

export type Answers<Of extends Server> = {
  readonly [Name in AnyOperation<Of>]?: Script<DataOf<Of, Name>, InputOf<Of, Name>>;
};
