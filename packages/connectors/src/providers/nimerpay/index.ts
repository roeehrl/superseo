/**
 * NimerPay, the platform's own payment provider: the paid plan of an organization, its invoices, and the page where
 * its owner types a card. Decision D47, chapter 20 section 3 (`billing`), chapter 27 section 19.
 *
 * The design names the provider and does not describe its API, and no description of it is public. So the API is
 * defined here and in ./notices.ts, by what `services/api/src/domain/controls/payments.ts` needs of it. All that they
 * say of paths and names of fields is that definition, and the rest of the platform knows none of it: when the real
 * API is another one, this folder and its recordings change.
 *
 * Which host it answers at is not guessed. It is a part of the credential, `api_host`, which the person who sets the
 * key takes from NimerPay's own documentation. Without it nothing is sent, so the key never goes to a host that nobody
 * confirmed. It is also how a key of the sandbox (chapter 26 section 15) goes to the sandbox.
 *
 * - `GET /v1/account` says whose the key is.
 * - `POST /v1/customers` makes a customer: `{ reference, name }` gives `{ id }`. The reference is our own id of the
 *   organization, and is one customer however often it is sent.
 * - `GET /v1/customers/{id}/subscription` is the paid plan as it stands, of a customer who pays for nothing too.
 * - `PUT` of the same puts the customer on `{ price }` from now on and takes back an end. `DELETE` ends the plan
 *   with the period that runs. Both answer what stands then.
 * - `GET /v1/customers/{id}/invoices?limit=&cursor=` are the invoices, the newest first.
 * - `POST /v1/customers/{id}/portal_sessions` opens the customer's own page for a short time.
 * - A change takes an `Idempotency-Key`: the same key again changes nothing and is answered the same.
 * - What goes wrong is `{ error: { code, message } }`.
 * - What changes there without us is told by a signed notice: ./notices.ts.
 *
 * The key is the platform's, in `provider_apps` under `nimerpay`. No customer connects NimerPay, so there is no
 * connection either: the host reads and writes with `connection_id: null`.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  type CheckResult,
  type ConnectorContext,
  type Credential,
  defineConnector,
  type PlatformApp,
  read,
  write,
} from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { cursor } from '../../core/fields.ts';
import type { FailedAnswer, OutgoingRequest, ReadError } from '../../core/http.ts';

const provider = 'nimerpay';
const reading = 'billing.read';
const changing = 'billing.write';

function keyOf({ api_key }: Credential): string {
  if (typeof api_key !== 'string' || api_key.trim() === '') {
    throw new ConnectorError('app_refused', 'The platform has no key for NimerPay', { provider });
  }
  return api_key.trim();
}
/** A name of the public web, in small letters: no address of a machine, no port and no path. */
const hostName = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

function hostOf({ api_host }: Credential): string | null {
  const host = typeof api_host === 'string' ? api_host.trim().toLowerCase() : '';
  return hostName.test(host) ? host : null;
}
/** The address of a path of the API. */
function api(app: Credential, path: string): string {
  const host = hostOf(app);
  if (host === null) {
    const text = 'The credential of the platform names no host at which NimerPay answers (`api_host`)';
    throw new ConnectorError('app_refused', text, { provider });
  }
  return `https://${host}/v1/${path}`;
}
const bearer = (credential: Credential) => ({ authorization: `Bearer ${keyOf(credential)}` });
const authorize = (context: ConnectorContext, { headers }: OutgoingRequest) =>
  headers.set('authorization', bearer(context.app).authorization);

const errorSchema = z.object({ error: z.object({ code: z.string(), message: z.string().optional() }) });

function readError({ body }: FailedAnswer): ReadError | null {
  const parsed = errorSchema.safeParse(body);
  if (!parsed.success) return null;
  const { code, message } = parsed.data.error;
  return { code, ...(message === undefined ? {} : { message }) };
}

const day = z.iso.date();
const currency = z.string().regex(/^[A-Z]{3}$/);
const customerId = z.string().min(1).max(200);

const subscriptionSchema = z.object({
  /** Null: no invoice is to come, as after an end. */
  next_invoice: z.object({ on: day, amount_cents: z.int(), currency }).nullable(),
  period_ends_on: day.nullable(),
  ends_with_period: z.boolean(),
  needs_card: z.boolean(),
});
const endedSchema = subscriptionSchema.extend({ ends_with_period: z.literal(true) });

const invoiceSchema = z.object({
  id: z.string().min(1),
  number: z.string().nullable(),
  state: z.enum(['draft', 'open', 'paid', 'void', 'uncollectible']),
  issued_on: day,
  due_on: day.nullable(),
  paid_on: day.nullable(),
  period_from: day.nullable(),
  period_to: day.nullable(),
  amount_cents: z.int(),
  currency,
  file_url: z.url({ protocol: /^https$/ }).nullable(),
});

const ofCustomer = ({ app }: ConnectorContext, customer: string, path: string) =>
  api(app, `customers/${encodeURIComponent(customer)}/${path}`);

/** Whose the key is. `given`: one that is not the platform's yet. */
async function account(context: ConnectorContext, given?: Credential) {
  const { body } = await context.http.send({
    url: api(given ?? context.app, 'account'),
    ...(given === undefined ? {} : { authorize: false, headers: bearer(given) }),
    answer: z.object({ id: z.string().min(1), name: z.string().min(1) }),
  });
  return body;
}

/** One step of a change. Each has a key of its own, which is the same at every try. */
const step = (key: string, name: string) =>
  ({
    headers: { 'idempotency-key': createHash('sha256').update(`${name}\n${key}`).digest('hex') },
    repeat: 'safe',
  }) as const;

const paymentsApp: PlatformApp = {
  key: provider,
  hosts: [],
  app_host: hostOf,
  public_fields: ['api_host'],
  credential: {
    text: null,
    parts: [
      { name: 'api_key', required: true },
      { name: 'api_host', required: true },
      // Signs the notices. Without it none is taken, and what changed there is seen at the next reading.
      { name: 'webhook_secret', required: false },
    ],
  },
  authorize,
  readError,
  async check(context) {
    await account(context);
    return { quotas: [] };
  },
};

export default defineConnector({
  provider,
  app: provider,
  platform_app: paymentsApp,
  hosts: [],
  app_host: hostOf,
  public_fields: ['api_host'],
  capabilities: [reading, changing],
  // A pace that no owner waits for, and that lets no organization hold up the others.
  limits: [
    { name: 'organization', scope: 'connection', amount: 60, per_ms: 60_000, burst: 20 },
    { name: 'app', scope: 'app', amount: 600, per_ms: 60_000, burst: 60 },
  ],
  credential_place: 'provider_apps',
  connect: {
    kind: 'key',
    fields: [
      { name: 'api_key', label: 'API key', secret: true, required: true },
      { name: 'api_host', label: 'Host of the API', secret: false, required: true },
    ],
    /** Tries a key at the host that the platform was told of. It is kept as the platform's own (`connector.key_set`), and in no connection. */
    async accept(context, { values }) {
      const { id, name } = await account(context, values);
      return {
        credential: null,
        expires_at: null,
        ends_at: null,
        external_id: id,
        external_name: name,
        scopes: [],
        can_write: true,
        resources: [],
      };
    },
  },
  authorize,
  readError,
  async check(context): Promise<CheckResult> {
    await account(context);
    return {
      capabilities: { [reading]: { state: 'works' }, [changing]: { state: 'works' } },
      quota_used: null,
    };
  },
  reads: {
    subscription: read({
      args: z.strictObject({ customer: customerId }),
      capability: reading,
      async run(context, { customer }) {
        const url = ofCustomer(context, customer, 'subscription');
        return (await context.http.send({ url, answer: subscriptionSchema })).body;
      },
    }),
    invoices: read({
      args: z.strictObject({
        customer: customerId,
        limit: z.int().min(1).max(100).default(50),
        /** NimerPay answers 400 to one that it did not give. */
        cursor,
      }),
      capability: reading,
      async run(context, { customer, limit, cursor }) {
        const { body } = await context.http.send({
          url: ofCustomer(context, customer, 'invoices'),
          query: { limit, cursor },
          answer: z.object({ invoices: z.array(invoiceSchema), next_cursor: z.string().min(1).nullable() }),
        });
        return body;
      },
    }),
    portal_session: read({
      args: z.strictObject({ customer: customerId }),
      capability: reading,
      async run(context, { customer }) {
        const { body } = await context.http.send({
          method: 'POST',
          url: ofCustomer(context, customer, 'portal_sessions'),
          // Whoever has the address is on the page. The answer of a request that brings its own key is not kept.
          headers: bearer(context.app),
          authorize: false,
          // One page more that nobody opens does no harm.
          repeat: 'safe',
          answer: z.object({ url: z.url({ protocol: /^https$/ }), expires_at: z.iso.datetime() }),
        });
        return body;
      },
    }),
  },
  writes: {
    change_subscription: write({
      args: z.strictObject({
        /** Null: the organization never paid, and is made a customer first. */
        customer: customerId.nullable(),
        organization: z.strictObject({ id: z.string().min(1), name: z.string().min(1) }),
        /** NimerPay's own id of it, `plans.payment_ref`. */
        price: z.string().min(1),
      }),
      answer: subscriptionSchema.extend({ customer: customerId }),
      capability: changing,
      repeat: 'safe',
      async run(context, { customer: known, organization, price }, { key }) {
        let customer = known;
        if (customer === null) {
          const made = await context.http.send({
            method: 'POST',
            url: api(context.app, 'customers'),
            json: { reference: organization.id, name: organization.name },
            ...step(key, 'customer'),
            answer: z.object({ id: customerId }),
          });
          customer = made.body.id;
        }
        const { body } = await context.http.send({
          method: 'PUT',
          url: ofCustomer(context, customer, 'subscription'),
          json: { price },
          ...step(key, 'subscription'),
          answer: subscriptionSchema,
        });
        return { ...body, customer };
      },
    }),
    end_subscription: write({
      args: z.strictObject({ customer: customerId }),
      answer: endedSchema,
      capability: changing,
      repeat: 'safe',
      async run(context, { customer }, { key }) {
        const { body } = await context.http.send({
          method: 'DELETE',
          url: ofCustomer(context, customer, 'subscription'),
          ...step(key, 'end'),
          answer: endedSchema,
        });
        return body;
      },
    }),
  },
});
