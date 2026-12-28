/** The vault of `browser`: labels, and boxes that nobody here can open. Chapter 24 sections 8 and 10.1. */
import { type MainData, refuse, type Wire } from '@superseo/api-contract/ops';
import contracts, { type vaultEntrySchema } from '@superseo/api-contract/ops/main/browser';
import { neverOpened } from '@superseo/guardrails/browser';
import type { z } from 'zod';
import { actorsOf } from '../../../actors.ts';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { cloudSealingKeys, doorOf, isOutOfReach, tellRunner } from '../../../domain/browser/door.ts';
import { runnersOf } from '../../../domain/browser/records.ts';
import { mayLiveInCloud, needsRunner } from '../../../domain/browser/sign-ins.ts';
import { queueForget } from '../../../domain/removals/forget.ts';
import { runwayJob } from '../../../domain/runway/consumer.ts';
import { sealingKeyId } from '../../../domain/secrets/broker/index.ts';
import { removeVaultEntry, saveVaultEntry, type VaultEntryFacts } from '../../../domain/secrets/vault.ts';
import { mustBeThere } from '../../../named.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

type Shown = Wire<z.output<typeof vaultEntrySchema>>;
type SealTo = Wire<MainData<'browser.vault_list'>>['seal_to'];

async function showEntries(ctx: ReadContext, rows: readonly VaultEntryFacts[]) {
  const named = await actorsOf(
    ctx,
    rows.map(({ set_by }) => ({ by: set_by })),
  );
  const runners = await runnersOf(
    ctx,
    rows.map(({ runner_id }) => runner_id),
  );
  return ({ runner_id, set_by, ...row }: VaultEntryFacts): Shown => ({
    id: row.id,
    account_id: row.account_id,
    kind: row.kind,
    label: row.label,
    origin: row.origin,
    place: row.place,
    runner: runners.get(runner_id ?? '') ?? null,
    set_by: named({ by: set_by }),
    set_at: row.set_at,
    last_used_at: row.last_used_at,
  });
}

/** The keys that this place opens boxes with today, the newest first. */
async function keysOf(ctx: ReadContext, at: { place: 'cloud' } | { place: 'runner'; runner_id: string }) {
  if (at.place === 'cloud') return cloudSealingKeys(ctx);
  const { sealing_key } = await needsRunner(ctx, at.runner_id);
  if (sealing_key === null) {
    throw refuse.state(
      'no key',
      'This runner has not sent its key yet. Update it, then try again.',
      'runner.get',
    );
  }
  return [sealing_key];
}

const kindWords = { password: 'password', totp_seed: 'authenticator secret' } as const;
const kindOf = (kind: string) => kindWords[kind as keyof typeof kindWords];

export const vault = mainPart(contracts, {
  'browser.vault_list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const rows = await ctx.trx
        .selectFrom('vault_entries')
        .select([
          'id',
          'account_id',
          'place',
          'runner_id',
          'kind',
          'label',
          'origin',
          'set_at',
          'set_by',
          'last_used_at',
        ])
        .where('org_id', '=', ctx.orgId)
        .$if(input.account_id !== undefined, (query) =>
          query.where('account_id', '=', input.account_id ?? ''),
        )
        .$if(input.kind !== undefined, (query) => query.where('kind', '=', input.kind ?? ''))
        .where(isAfter('set_at', 'id', readCursor(input.cursor)))
        .orderBy('set_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const entries = rows as VaultEntryFacts[];
      const show = await showEntries(ctx, entries.slice(0, input.limit));
      let seal_to: SealTo = null;
      if (input.seal_for !== undefined) {
        const [key] = await keysOf(ctx, input.seal_for);
        if (key === undefined) throw new Error('The cloud broker has no key to seal to');
        seal_to = { key_id: await sealingKeyId(key), public_key: Buffer.from(key).toString('base64') };
      }
      return { ...toPage(entries, input.limit, (row) => [row.set_at, row.id], show), seal_to };
    },
  },

  'browser.vault_set': {
    async run(ctx, input) {
      const { account_id, kind, label, sealed, at } = input;
      const account = await ctx.trx
        .selectFrom('accounts')
        .select(['id', 'runs_on', 'removed_at'])
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', account_id)
        .executeTakeFirst();
      if (account === undefined || account.removed_at !== null) throw refuse.notFound('account');
      if (at.place === 'cloud') mayLiveInCloud(account);
      const opens = neverOpened(input.origin, doorOf(ctx).platform_hosts);
      if (!opens.ok) throw refuse.invalid('origin', `${opens.reason}.`);
      const key_ids = await Promise.all((await keysOf(ctx, at)).map((key) => sealingKeyId(key)));
      const runner_id = at.place === 'runner' ? at.runner_id : null;
      const { facts, relay } = await saveVaultEntry(ctx.port, {
        account_id,
        kind,
        label,
        origin: input.origin,
        runner_id,
        sealed,
        key_ids,
      });
      ctx.record({ kind: 'vault_entry', id: facts.id, name: facts.label });
      // A new secret can end "the sign-in is lost" of the account's streams (21 section 28).
      await ctx.enqueue(runwayJob(ctx.orgId));
      const show = await showEntries(ctx, [facts]);
      if (runner_id !== null && relay !== null) {
        const hasIt = await tellRunner(ctx, runner_id, {
          kind: 'vault_set',
          vault_entry_id: facts.id,
          account_id,
          entry_kind: kind,
          origin: facts.origin,
          sealed: relay.toString('base64'),
        });
        // The platform keeps no box for a runner (D47), so there is nothing to give it later.
        if (!hasIt) {
          throw refuse.state('off', 'The runner is off. Enter the secret again when it is on.', 'runner.get');
        }
      }
      return show(facts);
    },
  },

  'browser.vault_remove': {
    async would(ctx, { vault_entry_id }) {
      const entry = await ctx.trx
        .selectFrom('vault_entries')
        .innerJoin('accounts', (join) =>
          join
            .onRef('accounts.id', '=', 'vault_entries.account_id')
            .onRef('accounts.org_id', '=', 'vault_entries.org_id'),
        )
        .select([
          'vault_entries.runner_id',
          'vault_entries.kind',
          'vault_entries.label',
          'vault_entries.origin',
          'accounts.handle',
        ])
        .where('vault_entries.org_id', '=', ctx.orgId)
        .where('vault_entries.id', '=', vault_entry_id)
        .executeTakeFirst();
      if (entry === undefined) throw refuse.notFound('vault entry');
      if (await isOutOfReach(ctx, entry.runner_id)) {
        return {
          what: `Deletes the label of the ${kindOf(entry.kind)} "${entry.label}" of ${entry.handle} for ${entry.origin}. The secret itself is on a runner that was revoked, which nothing reaches any more: delete it on that machine by hand.`,
        };
      }
      const next = entry.kind === 'password' ? 'sign-in' : 'code step';
      return {
        what: `Deletes the ${kindOf(entry.kind)} "${entry.label}" of ${entry.handle} for ${entry.origin}. The next ${next} there waits for a person.`,
      };
    },
    async run(ctx, { vault_entry_id }) {
      const entry = await removeVaultEntry(ctx.port, vault_entry_id);
      ctx.record({ kind: 'vault_entry', id: entry.id, name: entry.label });
      await ctx.enqueue(runwayJob(ctx.orgId));
      const on_runner = await queueForget(ctx, {
        record_kind: 'vault_entry',
        record_id: vault_entry_id,
        runner_id: entry.runner_id,
        file_key: null,
      });
      return { vault_entry_id, account_id: entry.account_id, label: entry.label, on_runner };
    },
  },
});
