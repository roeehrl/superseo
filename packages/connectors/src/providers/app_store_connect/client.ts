/**
 * How the App Store Connect API is asked: the signed token, the envelope of JSON:API, the pages, and how Apple
 * says that something is wrong.
 *
 * https://developer.apple.com/documentation/appstoreconnectapi (version 4.6.1)
 */
import { z } from 'zod';
import type { ConnectorContext } from '../../core/adapter.ts';
import { ConnectorError, type ConnectorErrorKind } from '../../core/errors.ts';
import type { FailedAnswer, ReadError } from '../../core/http.ts';
import { signJwt } from '../../core/jwt.ts';
import { readPages } from '../../core/pages.ts';

export const provider = 'app_store_connect';
const origin = 'https://api.appstoreconnect.apple.com';

/**
 * An account has one key for reading and may have a wider one for changing. The third is there only while an
 * account is being connected: it starts the reports. Chapter 04 section 3.
 */
export type KeyName = 'read' | 'write' | 'admin';

export interface KeySet {
  readonly issuer_id: string;
  readonly key_id: string;
  readonly private_key: string;
}

const credentialSchema = z.object({
  issuer_id: z.string(),
  key_id: z.string(),
  private_key: z.string(),
  write_key_id: z.string().optional(),
  write_private_key: z.string().optional(),
  admin_key_id: z.string().optional(),
  admin_private_key: z.string().optional(),
});

/** Null when the account did not give that key. */
export function keyOf(credential: unknown, name: KeyName): KeySet | null {
  const given = credentialSchema.parse(credential);
  const [key_id, private_key] = {
    read: [given.key_id, given.private_key],
    write: [given.write_key_id, given.write_private_key],
    admin: [given.admin_key_id, given.admin_private_key],
  }[name].map((value) => value?.trim());
  return key_id && private_key ? { issuer_id: given.issuer_id.trim(), key_id, private_key } : null;
}

/**
 * Apple names App Manager as the lowest role for the asset library. So its files are read with the key for
 * changes where the connection has one.
 */
export const fileKey = (context: ConnectorContext): KeyName =>
  keyOf(context.credential, 'write') === null ? 'read' : 'write';

const roles = { read: 'for reading', write: 'of the role App Manager', admin: 'of the role Admin' } as const;

export const wrong = (
  kind: ConnectorErrorKind,
  message: string,
  facts: { happened?: 'no' | 'unknown' } = {},
) => new ConnectorError(kind, message, { provider, ...facts });

export const unexpected = (problem: string) =>
  wrong('unexpected_answer', `The answer of App Store Connect is not as expected: ${problem}`);

/** Apple refuses a token that lives longer than 20 minutes, and asks to use one until it ends. */
const tokenLasts = 19 * 60_000;

const tokenOf = (context: ConnectorContext, { issuer_id, key_id, private_key }: KeySet) =>
  context.mint(`token of ${key_id}`, async () => {
    const now = context.clock.now().getTime();
    const issued = Math.floor(now / 1000);
    try {
      const value = signJwt({
        algorithm: 'ES256',
        private_key,
        key_id,
        claims: {
          iss: issuer_id,
          iat: issued,
          exp: issued + tokenLasts / 1000,
          aud: 'appstoreconnect-v1',
        },
      });
      return { value, expires_at: new Date(now + tokenLasts) };
    } catch (error) {
      // `signJwt` says what is wrong with the key and does not repeat it.
      throw wrong('credential_refused', error instanceof Error ? error.message : 'The key cannot be used');
    }
  });

// ------------------------------------------------------------------------------------------------- shapes

/** Apple writes a moment with the offset of California. */
export const moment = z
  .string()
  .refine((text) => Number.isFinite(Date.parse(text)))
  .transform((text) => new Date(text).toISOString());

/** Apple leaves a field out, or sends null, where it holds nothing. */
export const text = z
  .string()
  .nullish()
  .transform((value) => value ?? null);
export const maybeMoment = moment.nullish().transform((value) => value ?? null);
export const flag = z
  .boolean()
  .nullish()
  .transform((value) => value ?? null);

const id = z.object({ id: z.string() });
export const toOne = z
  .object({ data: id.nullish() })
  .nullish()
  .transform((link) => link?.data?.id ?? null);
export const toMany = z
  .object({ data: z.array(id).nullish() })
  .nullish()
  .transform((link) => (link?.data ?? []).map((item) => item.id));

export const resource = <Attributes extends z.ZodRawShape>(type: string, attributes: Attributes) =>
  z.object({ type: z.literal(type), id: z.string(), attributes: z.object(attributes) });
export const linked = <Attributes extends z.ZodRawShape, Links extends z.ZodRawShape>(
  type: string,
  attributes: Attributes,
  relationships: Links,
) =>
  z.object({
    type: z.literal(type),
    id: z.string(),
    attributes: z.object(attributes),
    relationships: z.object(relationships),
  });
/** Where only the id counts. */
export const bare = (type: string) => z.object({ type: z.literal(type), id: z.string() });

const includedSchema = z.array(z.looseObject({ type: z.string(), id: z.string() })).nullish();
type Included = readonly { readonly type: string; readonly id: string }[];

/** The included records of one type, by their id. */
export function pick<Item extends { id: string }>(
  included: Included,
  type: string,
  schema: z.ZodType<Item>,
): Map<string, Item> {
  const found = new Map<string, Item>();
  for (const item of included.filter((one) => one.type === type)) {
    const parsed = schema.safeParse(item);
    if (!parsed.success) {
      const [issue] = parsed.error.issues;
      throw unexpected(`included ${type}.${issue?.path.join('.')} (${issue?.code})`);
    }
    found.set(item.id, parsed.data);
  }
  return found;
}

/** `{ data: { type, id } }`, as a relationship is written. */
export const ref = (type: string, to: string) => ({ data: { type, id: to } });
export const refs = (type: string, to: readonly string[]) => ({
  data: to.map((one) => ({ type, id: one })),
});

// ------------------------------------------------------------------------------------------------- client

type Query = Readonly<Record<string, string | number | boolean | null | undefined>>;

interface Listed<Item> {
  readonly items: Item[];
  readonly included: Included;
  /** Where the next read goes on. Null when everything was read. */
  readonly next: string | null;
}

/** Apple's largest page. */
const pageSize = 200;

export function apiOf(context: ConnectorContext, name: KeyName) {
  // The header is set here and not in `authorize`, which would also give it to the servers of the files.
  const signed = async () => {
    const key = keyOf(context.credential, name);
    if (key === null) throw wrong('forbidden', `The connection has no key ${roles[name]}`);
    return { authorization: `Bearer ${await tokenOf(context, key)}` };
  };

  return {
    async get<Item>(path: string, query: Query, item: z.ZodType<Item>) {
      const { body, headers } = await context.http.send({
        url: `${origin}${path}`,
        query,
        headers: await signed(),
        answer: z.object({ data: item, included: includedSchema }),
      });
      return { data: body.data, included: body.included ?? [], headers };
    },

    /** Null where Apple answers that it is not there. */
    async getIfThere<Item>(path: string, item: z.ZodType<Item>): Promise<Item | null> {
      try {
        const { body } = await context.http.send({
          url: `${origin}${path}`,
          headers: await signed(),
          // An empty relationship is `data: null`, and one that never was is 404.
          answer: z.object({ data: item.nullable() }),
        });
        return body.data;
      } catch (error) {
        if (error instanceof ConnectorError && error.kind === 'not_found') return null;
        throw error;
      }
    },

    /** A whole list, or as many pages as are asked for. */
    async list<Item>(
      path: string,
      query: Query,
      item: z.ZodType<Item>,
      options: {
        from?: string | null;
        most_pages?: number;
        /** Null for a list that takes none. */
        limit?: number | null;
        enough?: (items: readonly Item[]) => boolean;
      } = {},
    ): Promise<Listed<Item>> {
      const included: { type: string; id: string }[] = [];
      const { from = null, most_pages = 100, limit = pageSize, enough } = options;
      const { items, next } = await readPages<Item, string>({
        provider: 'app_store_connect',
        from,
        most_pages,
        ...(enough === undefined ? {} : { enough }),
        page: async (cursor) => {
          const { body } = await context.http.send({
            url: `${origin}${path}`,
            query: { ...query, limit, cursor },
            headers: await signed(),
            answer: z.object({
              data: z.array(item),
              included: includedSchema,
              links: z.object({ next: z.string().nullish() }).nullish(),
            }),
          });
          included.push(...(body.included ?? []));
          const link = body.links?.next ?? null;
          if (link === null) return { items: body.data, next: null };
          // Only the cursor is taken from the address, so that no answer says where the token goes.
          const after = new URL(link, origin).searchParams.get('cursor');
          if (after === null) throw unexpected('links.next has no cursor');
          return { items: body.data, next: after };
        },
      });
      return { items, included, next };
    },

    /** Creates or changes, and answers the record. */
    async send<Item>(
      method: 'POST' | 'PATCH',
      path: string,
      json: { data: object; included?: readonly object[] },
      item: z.ZodType<Item>,
    ): Promise<Item> {
      const { body } = await context.http.send({
        method,
        url: `${origin}${path}`,
        json,
        headers: await signed(),
        answer: z.object({ data: item }),
      });
      return body.data;
    },

    /** Links records to each other, or puts them in order: Apple answers nothing that is of use. */
    async post(path: string, json: { data: object }): Promise<void> {
      await context.http.send({
        method: 'POST',
        url: `${origin}${path}`,
        json,
        headers: await signed(),
        answer: 'nothing',
      });
    },

    /** Removes. What is gone already is what was wanted. */
    async remove(path: string): Promise<void> {
      await context.http.send({
        method: 'DELETE',
        url: `${origin}${path}`,
        headers: await signed(),
        answer: 'nothing',
        also_ok: [404],
      });
    },
  };
}
export type Api = ReturnType<typeof apiOf>;

// ------------------------------------------------------------------------------------------------- errors

const errorsSchema = z.object({
  errors: z
    .array(
      z.object({
        code: z.string().nullish(),
        title: z.string().nullish(),
        detail: z.string().nullish(),
        source: z.object({ pointer: z.string().nullish(), parameter: z.string().nullish() }).nullish(),
      }),
    )
    .min(1),
});

/** `user-hour-lim:3500;user-hour-rem:500;`, over the last 60 minutes. */
export function readQuota(headers: Headers): { limit: number; left: number } | null {
  const given = headers.get('x-rate-limit') ?? '';
  const limit = /user-hour-lim:(\d+)/.exec(given)?.[1];
  const left = /user-hour-rem:(\d+)/.exec(given)?.[1];
  if (limit === undefined || left === undefined || Number(limit) === 0) return null;
  return { limit: Number(limit), left: Number(left) };
}

/** The hour rolls, and Apple names no moment: after this long a sixth of it is free again. */
const pauseAfterHour = 10 * 60_000;

export function readAppleError({ status, headers, body }: FailedAnswer): ReadError | null {
  const at = Date.parse(headers.get('date') ?? '');
  const isSpent = status === 429 && readQuota(headers)?.left === 0 && !headers.has('retry-after');
  const pause = isSpent && Number.isFinite(at) ? { retry_at: new Date(at + pauseAfterHour) } : {};
  const parsed = errorsSchema.safeParse(body);
  const [first] = parsed.success ? parsed.data.errors : [];
  if (!parsed.success || first === undefined) return pause;
  const messages = parsed.data.errors.slice(0, 3).map(({ title, detail, source }) => {
    const place = source?.pointer ?? source?.parameter;
    return `${detail ?? title ?? 'no reason given'}${place ? ` (${place})` : ''}`;
  });
  return { ...pause, ...(first.code ? { code: first.code } : {}), message: messages.join('. ') };
}

/** Apple refuses the key, or what its role asks for. */
export const isRefusedKey = (error: unknown): error is ConnectorError =>
  error instanceof ConnectorError && ['credential_refused', 'forbidden'].includes(error.kind);

/**
 * A failure of a server that holds files. Its addresses are signed and end after minutes, so its refusal is
 * about the address, and says nothing about the key of the connection.
 */
export const isRefusedAddress = (error: unknown): boolean =>
  error instanceof ConnectorError &&
  ['credential_refused', 'forbidden', 'invalid', 'not_found'].includes(error.kind) &&
  error.status !== null;

// ---------------------------------------------------------------------------------------------- arguments

export const appId = z.string().regex(/^\d+$/, 'Give the Apple ID of the app: a number');
/**
 * For what Apple knows by an id of its own, and nowhere says of which app. Where a person chose some of the apps for
 * the connection, the host wants to hear which one it is.
 */
export const ofApp = () => ({ app_id: appId.optional() });
/** An id goes into an address. */
export const recordId = z.string().regex(/^[\w.~=-]+$/);
export const locale = z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/);
export const platform = z.enum(['IOS', 'MAC_OS', 'TV_OS', 'VISION_OS']);
export const day = z.iso.date();
export { moment as instant } from '../../core/fields.ts';

/** The clocks of Apple and of us may differ by this much. */
const clocksDiffer = 5 * 60_000;
/** Whether what Apple dates `at` can be the work of a write that began at `since`. */
export const isSince = (at: string | null, since: Date) =>
  at === null || Date.parse(at) >= since.getTime() - clocksDiffer;
export const sameMoment = (a: string | null, b: string | undefined) =>
  a === null || b === undefined ? a === null && b === undefined : Date.parse(a) === Date.parse(b);
