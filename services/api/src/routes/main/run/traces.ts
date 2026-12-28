/** Traces out of the platform: a file, or the organization's own trace store. Chapter 03 section 8. */
import { refuse } from '@superseo/api-contract/ops';
import contracts, { type traceDestinationSchema } from '@superseo/api-contract/ops/main/run';
import { orgFileKey } from '@superseo/api-contract/ports';
import { z } from 'zod';
import { actorsOf } from '../../../actors.ts';
import type { ReadContext, WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { agentNameOf } from '../../../domain/runs/about.ts';
import { type FoundRun, findOpenRun } from '../../../domain/runs/private.ts';
import { expiresAt } from '../../../files/index.ts';
import { webhookAddressProblem } from '../../../hub/webhooks/address.ts';

type Destination = z.infer<typeof traceDestinationSchema>;

const carriesSchema = z.enum(['time_and_cost', 'content']);
const usualCarries = 'time_and_cost';

const readRow = (ctx: ReadContext) =>
  ctx.trx.selectFrom('trace_destinations').selectAll().where('org_id', '=', ctx.orgId).executeTakeFirst();

async function readDestination(ctx: ReadContext): Promise<Destination | null> {
  const row = await readRow(ctx);
  if (row === undefined) return null;
  const setBy = { by: row.set_by, via: row.set_via_login_id };
  const named = await actorsOf(ctx, [setBy]);
  return {
    url: row.url,
    carries: carriesSchema.parse(row.carries),
    header_set_at: row.header_set_at?.toISOString() ?? null,
    set_by: named(setBy),
    set_at: row.updated_at.toISOString(),
  };
}

/** The worker calls the address from inside our network, so it is held to the rule of a webhook's. */
function checkAddress(url: string): void {
  const problem = webhookAddressProblem(url);
  if (problem !== null) throw refuse.invalid('url', problem);
}

function checkHeader(header: string): void {
  if (/[^\x20-\x7e]/.test(header)) {
    throw refuse.invalid('header', 'A header is one line of plain letters, digits and signs.');
  }
}

const whatCarries = (carries: Destination['carries']): string =>
  carries === 'content'
    ? 'the steps with their content'
    : 'the steps with their time and cost, and no content';

interface Asked {
  readonly url: string | null;
  readonly carries?: Destination['carries'] | undefined;
  readonly header?: string | null | undefined;
}

function checkAsked({ url, carries, header }: Asked): void {
  if (url === null) {
    if (carries !== undefined)
      throw refuse.invalid('carries', 'Nothing is carried once the address is cleared.');
    if (typeof header === 'string') throw refuse.invalid('header', 'A header goes with an address.');
    return;
  }
  checkAddress(url);
  if (typeof header === 'string') checkHeader(header);
}

/** A header goes to the host it was typed for, and to no other. */
function keepsHeader(before: { url: string; header_secret_id: string | null }, asked: Asked): boolean {
  if (asked.header !== undefined || asked.url === null || before.header_secret_id === null) return false;
  if (new URL(before.url).host !== new URL(asked.url).host) {
    throw refuse.invalid('header', 'The address has another host. Type the header for it, or null for none.');
  }
  return true;
}

async function sealHeader(ctx: WriteContext, header: string): Promise<string> {
  const id = ctx.ids.next();
  await ctx.trx
    .insertInto('connection_secrets')
    .values({
      id,
      org_id: ctx.orgId,
      used_for: 'trace_header',
      label: 'Header of the trace store',
      ciphertext: await ctx.secrets.seal(ctx.port, { table: 'connection_secrets', id }, header),
      set_at: ctx.now,
      set_by: ctx.who.membership_id,
    })
    .execute();
  return id;
}

async function fileFor(ctx: WriteContext, run: FoundRun) {
  const id = ctx.ids.next();
  const expires_at = expiresAt('trace', ctx.now);
  await ctx.trx
    .insertInto('files')
    .values({
      id,
      org_id: ctx.orgId,
      product_id: run.product_id,
      kind: 'trace',
      name: `trace-${run.agent_type}-${run.id.slice(0, 8)}.json`,
      r2_key: orgFileKey(ctx.orgId, 'trace', id),
      content_type: 'application/json',
      made_by: ctx.who.membership_id,
      made_via_login_id: ctx.who.login_id,
      run_id: run.id,
      expires_at,
    })
    .execute();
  await ctx.created({ table: 'files', id, state: 'preparing', product_id: run.product_id });
  return { run_id: run.id, file_id: id, expires_at };
}

export const traces = mainPart(contracts, {
  'run.trace_export': {
    async run(ctx, { run_ids, to }) {
      const runs: FoundRun[] = [];
      for (const id of [...new Set(run_ids)]) runs.push(await findOpenRun(ctx, id));
      const destination = to === 'destination' ? await readRow(ctx) : undefined;
      if (to === 'destination' && destination === undefined) {
        throw refuse.state('not set', 'No destination for traces is set.', 'run.trace_destination_set');
      }
      const files = [];
      for (const run of runs) {
        const file = to === 'file' ? await fileFor(ctx, run) : null;
        if (file !== null) files.push(file);
        await ctx.enqueue({
          kind: 'data.trace_export',
          payload: { org_id: ctx.orgId, run_id: run.id },
          // One job fills one file, and a run that already waits to be sent is sent once.
          key: `data.trace_export:${file?.file_id ?? `sent:${run.id}`}`,
        });
      }
      const [first] = runs;
      if (first === undefined) throw refuse.invalid('run_ids', 'Name one run at the least.');
      const others = runs.length === 1 ? '' : ` and ${runs.length - 1} more`;
      ctx.record({
        kind: 'run',
        id: first.id,
        name: `Trace of the ${agentNameOf(first.agent_type, null)}${others}`,
        product_id: runs.every(({ product_id }) => product_id === first.product_id) ? first.product_id : null,
      });
      ctx.audit({
        details: {
          run_ids: runs.map(({ id }) => id),
          to,
          ...(destination === undefined ? {} : { host: new URL(destination.url).host }),
        },
      });
      return { to, files, destination: destination?.url ?? null };
    },
  },

  'run.trace_destination_get': {
    run: async (ctx) => ({ destination: await readDestination(ctx) }),
  },

  'run.trace_destination_set': {
    async would(ctx, input) {
      checkAsked(input);
      const before = await readRow(ctx);
      if (input.url === null) {
        return {
          what:
            before === undefined
              ? 'No destination for traces is set, so nothing changes.'
              : `Traces are no longer sent to ${before.url}. Its header is deleted. An export is then a file.`,
        };
      }
      const keeps = before !== undefined && keepsHeader(before, input);
      const carries = input.carries ?? carriesSchema.parse(before?.carries ?? usualCarries);
      const header =
        typeof input.header === 'string'
          ? 'The new header is stored sealed and never shown again.'
          : keeps
            ? 'The header stays.'
            : 'It is sent without a header.';
      return {
        what: `Traces that a member with the role Admin exports to it go to ${input.url}, outside the platform. They carry ${whatCarries(carries)}. ${header}`,
      };
    },
    async run(ctx, input) {
      checkAsked(input);
      const before = await readRow(ctx);
      if (input.url === null) {
        if (before === undefined) {
          ctx.unchanged();
          return { destination: null };
        }
        await ctx.trx.deleteFrom('trace_destinations').where('org_id', '=', ctx.orgId).execute();
        await dropSecret(ctx, before.header_secret_id);
        ctx.record({ kind: 'trace_destination', id: ctx.orgId, name: 'Destination for traces' });
        ctx.audit({ details: { cleared: true, host: new URL(before.url).host } });
        return { destination: null };
      }
      const keeps = before !== undefined && keepsHeader(before, input);
      const carries = input.carries ?? carriesSchema.parse(before?.carries ?? usualCarries);
      const isSame = before?.url === input.url && before.carries === carries;
      if (isSame && (keeps || (typeof input.header !== 'string' && before.header_secret_id === null))) {
        ctx.unchanged();
        return { destination: await readDestination(ctx) };
      }
      const secretId = keeps
        ? before.header_secret_id
        : typeof input.header === 'string'
          ? await sealHeader(ctx, input.header)
          : null;
      const row = {
        url: input.url,
        carries,
        header_secret_id: secretId,
        header_set_at: keeps ? before.header_set_at : secretId === null ? null : ctx.now,
        set_by: ctx.who.membership_id,
        set_via_login_id: ctx.who.login_id,
      };
      await ctx.trx
        .insertInto('trace_destinations')
        .values({ org_id: ctx.orgId, ...row })
        .onConflict((conflict) => conflict.column('org_id').doUpdateSet(row))
        .execute();
      if (!keeps) await dropSecret(ctx, before?.header_secret_id ?? null);
      ctx.record({ kind: 'trace_destination', id: ctx.orgId, name: 'Destination for traces' });
      ctx.audit({
        details: { host: new URL(input.url).host, carries, has_header: secretId !== null },
      });
      return { destination: await readDestination(ctx) };
    },
  },
});

async function dropSecret(ctx: WriteContext, id: string | null): Promise<void> {
  if (id === null) return;
  await ctx.trx
    .deleteFrom('connection_secrets')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('used_for', '=', 'trace_header')
    .execute();
}
