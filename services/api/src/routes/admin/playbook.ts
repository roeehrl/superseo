import { type AdminInput, refuse } from '@superseo/api-contract/ops';
import { playbookTypeSchema } from '@superseo/api-contract/ops/admin/evaluation';
import contracts from '@superseo/api-contract/ops/admin/playbook';
import { json } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import { describeRuns, readRuns, runRows } from '../../domain/evaluations/comparisons.ts';
import {
  changeItems,
  changeRows,
  checkProposal,
  keepLayer,
  readGivenItems,
  readOwnLayer,
} from '../../domain/evaluations/drafts.ts';
import {
  comparedWith,
  describeVersion,
  describeVersions,
  isSameLayer,
  liveOf,
  lockPlaybook,
  nameOf,
  type PlaybookType,
  proposalsBehind,
  putInService,
  readRunsAbout,
  readStanding,
  readVersions,
  readWatch,
  readWhole,
  refOf,
  refuseTakenBack,
  rollBackProposals,
  type VersionRow,
  versionOf,
  winOf,
} from '../../domain/evaluations/playbooks.ts';
import { playbookTask } from '../../domain/evaluations/start.ts';
import { describeShadow, startShadow, stopShadow } from '../../domain/models/shadows.ts';

const types: readonly PlaybookType[] = playbookTypeSchema.options;

/** What `playbook.promote` asks before a version goes live, for its question and for itself. */
async function readPromoted(ctx: ReadContext, input: AdminInput<'playbook.promote'>) {
  if (input.override_reason !== undefined) ctx.needRole('owner');
  const versions = await readVersions(ctx, input.product_type);
  const next = versionOf(versions, input.version);
  const from = liveOf(versions);
  if (next.state === 'live') return { versions, next, from, isOverridden: false };
  if (next.state === 'retired') {
    throw refuse.state(
      'retired',
      'A rollback makes the version before the live one live again. Save anything else as a new version.',
      'playbook.rollback',
    );
  }
  await refuseTakenBack(ctx, next);
  const gate = winOf(next, versions, await readStanding(ctx, [next]), ctx.now);
  if (input.eval_run_id !== undefined && input.eval_run_id !== next.eval_run_id) {
    throw refuse.invalid('eval_run_id', 'It is not the last comparison of this version.');
  }
  if (!gate.is_met && !(gate.can_be_overridden && input.override_reason !== undefined)) {
    throw refuse.state(
      'not through its comparison',
      `${gate.why}.`,
      gate.why?.includes('still running') ? 'evaluation.run_get' : 'evaluation.run',
    );
  }
  return { versions, next, from, isOverridden: !gate.is_met };
}

/** The version that `playbook.rollback` goes back from, the one it goes back to, and what is undone with it. */
async function readRollback(ctx: ReadContext, { product_type }: AdminInput<'playbook.rollback'>) {
  const versions = await readVersions(ctx, product_type);
  const from = liveOf(versions);
  if (from === null) {
    throw refuse.state('without a live version', 'There is nothing to go back from.', 'playbook.promote');
  }
  const next = versions.find(({ id }) => id === from.previous_id);
  if (next === undefined) {
    throw refuse.state('on its first version', 'No version served before it.', 'playbook.draft_save');
  }
  return { versions, from, next, proposals: await proposalsBehind(ctx, from, next) };
}

const wordsOfChanges = (row: VersionRow, before: VersionRow | null) => {
  const items = row.items.length;
  const rows = row.rows.length;
  return `${items} ${items === 1 ? 'item' : 'items'} and ${rows} ${rows === 1 ? 'row' : 'rows'}${before === null ? '' : `, where version ${before.version} has ${before.items.length} and ${before.rows.length}`}`;
};
const shadowed = (versions: readonly VersionRow[]) =>
  versions.some(({ state }) => state === 'in_shadow') ? ['The shadow run of this playbook ends.'] : [];

export default adminRoutes(contracts, {
  'playbook.list': {
    async run(ctx, input) {
      const { rows: products } = await sql<{ product_type: string | null; n: number }>`
        select product_type, n from app.products_by_type()`.execute(ctx.trx);
      const untriedTypes = new Set(['browser_extension', 'desktop_plugin', 'appliance']);
      const playbooks = [];
      for (const type of input.product_type === undefined ? types : [input.product_type]) {
        const versions = await readVersions(ctx, type);
        const shown = await describeVersions(ctx, versions, versions);
        const count = products.find((one) => one.product_type === type)?.n ?? 0;
        playbooks.push({
          product_type: type,
          products: count,
          is_untried: untriedTypes.has(type) && count === 0,
          live_version: liveOf(versions)?.version ?? null,
          waiting: shown
            .filter(({ state, gate }) => (state === 'in_evaluation' || state === 'in_shadow') && gate.is_met)
            .map(({ version }) => version),
          versions: shown,
        });
      }
      return { playbooks };
    },
  },

  'playbook.get': {
    async run(ctx, { product_type, version, compare }) {
      const versions = await readVersions(ctx, product_type);
      const row = version === undefined ? (liveOf(versions) ?? versions[0]) : versionOf(versions, version);
      if (row === undefined) throw refuse.notFound('version of this playbook');
      if (compare === row.version)
        throw refuse.invalid('compare', 'Name another version than the one you read.');
      const before = compare === undefined ? comparedWith(row, versions) : versionOf(versions, compare);
      const [shown] = await describeVersions(ctx, [row], versions);
      if (shown === undefined) throw new Error(`The version ${row.id} was not read`);
      return {
        ...shown,
        ...(await readWhole(ctx, row, before)),
        comparisons: await describeRuns(ctx, await readRunsAbout(ctx, [row])),
        watch: await readWatch(ctx, row),
      };
    },
  },

  'playbook.draft_save': {
    async run(ctx, input) {
      const { product_type: type, note } = input;
      await lockPlaybook(ctx, type);
      const versions = await readVersions(ctx, type);
      const live = liveOf(versions);
      const draft = input.version === undefined ? null : versionOf(versions, input.version);
      if (draft !== null && draft.state !== 'draft' && draft.state !== 'in_evaluation') {
        throw refuse.state(
          draft.state.replace('_', ' '),
          'Leave the version out to keep the change as a new one.',
          'playbook.draft_save',
        );
      }
      if (draft?.state === 'in_evaluation') {
        const [run] = readRuns(
          await runRows(ctx)
            .where('e.id', '=', draft.eval_run_id ?? draft.id)
            .execute(),
        );
        if (run !== undefined && run.finished_at === null) {
          throw refuse.state(
            'being compared',
            'Wait for the result, or save a new version.',
            'evaluation.run_get',
          );
        }
        // What won is what may go live, word for word. A change to it is another version, with its own comparison.
        if (run?.won === true) {
          throw refuse.state(
            'the winner of its comparison',
            'Leave the version out to keep the change as a new one.',
            'playbook.draft_save',
          );
        }
      }
      if (input.proposal_id !== undefined) {
        if (input.items.length === 0) {
          throw refuse.invalid(
            'proposal_id',
            'It goes with the change of the instruction layer that it asked for.',
          );
        }
        await checkProposal(ctx, input.proposal_id, draft);
      }
      const base = draft ?? live;
      const own = await readOwnLayer(ctx, draft);
      const given = await readGivenItems(ctx, type, own);
      const items = changeItems(type, base?.items ?? [], input.items, { live, given });
      const rows = await changeRows(ctx, type, base?.rows ?? [], input.rows);
      const summary = input.summary ?? base?.summary ?? '';
      const isAs = (row: VersionRow | null) =>
        JSON.stringify(items) === JSON.stringify(row?.items ?? []) &&
        JSON.stringify(rows) === JSON.stringify(row?.rows ?? []) &&
        summary === (row?.summary ?? '');
      if (draft === null && isAs(live)) {
        throw refuse.invalid('items', 'Say what the new version changes: an item, a row or the summary.');
      }
      const isUnchanged =
        draft !== null &&
        isAs(draft) &&
        note === draft.note &&
        (input.proposal_id ?? draft.layer_proposal_id) === draft.layer_proposal_id;
      const id = draft?.id ?? ctx.ids.next();
      const version = draft?.version ?? (versions[0]?.version ?? 0) + 1;
      if (isUnchanged) ctx.unchanged();
      else {
        const instruction_version_id = await keepLayer(ctx, {
          type,
          items,
          summary,
          proposalId: input.proposal_id ?? null,
          live,
          draft,
          own,
        });
        const values = { instruction_version_id, catalog_rows: json(rows), note };
        if (draft === null) {
          await ctx.trx
            .insertInto('playbook_versions')
            .values({
              id,
              product_type: type,
              version,
              ...values,
              created_by_identity_id: ctx.who.identity_id,
              created_at: ctx.now,
            })
            .execute();
          await ctx.created({ table: 'playbook_versions', id, state: 'draft' });
        } else {
          await ctx.trx
            .updateTable('playbook_versions')
            .set({ ...values, eval_run_id: null })
            .where('id', '=', id)
            .execute();
          await ctx.transition({ table: 'playbook_versions', id, to: 'draft' });
        }
      }
      ctx.record({ kind: 'playbook_version', id, name: nameOf({ product_type: type, version }) });
      ctx.audit({
        reason: note,
        details: {
          product_type: type,
          version,
          is_new: draft === null,
          items_changed: input.items.length,
          rows_changed: input.rows.length,
          proposal_id: input.proposal_id ?? null,
        },
      });
      return describeVersion(ctx, type, id);
    },
  },

  'playbook.shadow_start': {
    async run(ctx, input) {
      const { product_type: type } = input;
      await lockPlaybook(ctx, type);
      const versions = await readVersions(ctx, type);
      const row = versionOf(versions, input.version);
      if (row.state === 'in_shadow') {
        throw refuse.state('in shadow already', 'Stop that run first.', 'playbook.shadow_stop');
      }
      if (row.state === 'live' || row.state === 'retired') {
        throw refuse.state(
          row.state,
          'A candidate is a version that did not go live yet.',
          'playbook.draft_save',
        );
      }
      await refuseTakenBack(ctx, row);
      const gate = winOf(row, versions, await readStanding(ctx, [row]), ctx.now);
      if (!gate.is_met) {
        throw refuse.state(
          'without a won comparison',
          `${gate.why}. Only a version that won runs beside the live one.`,
          'evaluation.run',
        );
      }
      if (isSameLayer(row, liveOf(versions))) {
        throw refuse.state(
          'the same as the live version in its instruction layer',
          'A live call shows that layer alone, so a shadow run could not tell the two apart. It may be promoted without one.',
          'playbook.promote',
        );
      }
      // `startShadow` refuses it too, but not in the words of a playbook.
      const other = await ctx.trx
        .selectFrom('shadow_runs as s')
        .innerJoin('playbook_versions as p', 'p.id', 's.candidate_playbook_version_id')
        .select(['p.product_type', 'p.version'])
        .where('s.task', '=', playbookTask)
        .where('s.ended_at', 'is', null)
        .executeTakeFirst();
      if (other !== undefined) {
        throw refuse.state(
          'waiting for another shadow run',
          `One candidate of ${playbookTask} is tried at a time. Stop that of the playbook ${other.product_type}, version ${other.version}, first.`,
          'playbook.shadow_stop',
        );
      }
      const id = await startShadow(ctx, {
        task: playbookTask,
        candidate: { playbookVersionId: row.id },
        liveShare: input.live_share,
        costCeilingMicros: input.cost_ceiling_micros,
        days: input.days,
      });
      await ctx.transition({
        table: 'playbook_versions',
        id: row.id,
        to: 'in_shadow',
        set: { shadow_ends_at: new Date(ctx.now.getTime() + input.days * 86_400_000) },
      });
      ctx.record({ kind: 'shadow_run', id, name: nameOf(row) });
      ctx.audit({
        details: {
          product_type: type,
          version: row.version,
          live_share: input.live_share,
          cost_ceiling_micros: input.cost_ceiling_micros,
          days: input.days,
        },
      });
      return describeShadow(ctx, id);
    },
  },

  'playbook.shadow_stop': {
    async run(ctx, input) {
      await lockPlaybook(ctx, input.product_type);
      const row = versionOf(await readVersions(ctx, input.product_type), input.version);
      if (row.state !== 'in_shadow') {
        throw refuse.state(row.state.replace('_', ' '), 'It is in no shadow run.', 'playbook.get');
      }
      const run = await ctx.trx
        .selectFrom('shadow_runs')
        .select(['id', 'ended_at'])
        .where('candidate_playbook_version_id', '=', row.id)
        .orderBy('started_at', 'desc')
        .limit(1)
        .executeTakeFirst();
      if (run === undefined) throw refuse.notFound('shadow run');
      // One that spent its ceiling ended by itself, and the version still stands in shadow.
      if (run.ended_at === null) await stopShadow(ctx, run.id);
      await ctx.transition({ table: 'playbook_versions', id: row.id, to: 'in_evaluation' });
      ctx.record({ kind: 'shadow_run', id: run.id, name: nameOf(row) });
      ctx.audit({ details: { product_type: row.product_type, version: row.version } });
      return describeShadow(ctx, run.id);
    },
  },

  'playbook.promote': {
    async would(ctx, input) {
      const { versions, next, from, isOverridden } = await readPromoted(ctx, input);
      if (next.state === 'live') return { what: `Version ${next.version} is live already.` };
      return {
        what: [
          `Version ${next.version} of the playbook ${next.product_type} would be live for runs that start after it: ${wordsOfChanges(next, from)}.`,
          from === null ? 'No version is live now.' : `Version ${from.version} is retired.`,
          ...(isOverridden ? ['It would be shown as not evaluated.'] : []),
          ...shadowed(versions),
        ].join(' '),
      };
    },
    async run(ctx, input) {
      await lockPlaybook(ctx, input.product_type);
      const { versions, next, from, isOverridden } = await readPromoted(ctx, input);
      ctx.record({ kind: 'playbook_version', id: next.id, name: nameOf(next) });
      if (next.state === 'live') {
        ctx.unchanged();
        return {
          version: await describeVersion(ctx, next.product_type, next.id),
          replaced: null,
          ended_shadow_run_ids: [],
          rolled_back_proposal_ids: [],
        };
      }
      const reason = isOverridden ? (input.override_reason ?? null) : null;
      const ended = await putInService(ctx, {
        versions,
        next,
        set: { previous_id: from?.id ?? null, override_reason: reason },
      });
      ctx.audit({
        ...(reason === null ? {} : { reason }),
        details: {
          product_type: next.product_type,
          before_version: from?.version ?? null,
          after_version: next.version,
          eval_run_id: next.eval_run_id,
          is_overridden: isOverridden,
          ended_shadow_run_ids: ended,
        },
      });
      return {
        version: await describeVersion(ctx, next.product_type, next.id),
        replaced: from === null ? null : refOf(from),
        ended_shadow_run_ids: ended,
        rolled_back_proposal_ids: [],
      };
    },
  },

  'playbook.rollback': {
    async would(ctx, input) {
      const { versions, from, next, proposals } = await readRollback(ctx, input);
      return {
        what: [
          `Version ${next.version} of the playbook ${from.product_type} would be live again for runs that start after it, in the place of version ${from.version}: ${wordsOfChanges(next, from)}.`,
          ...(proposals.length === 0
            ? []
            : [
                `${proposals.length === 1 ? 'One proposal' : `${proposals.length} proposals`} behind version ${from.version} would be rolled back.`,
              ]),
          ...shadowed(versions),
        ].join(' '),
      };
    },
    async run(ctx, input) {
      await lockPlaybook(ctx, input.product_type);
      const { versions, from, next, proposals } = await readRollback(ctx, input);
      const ended = await putInService(ctx, { versions, next, set: {} });
      await rollBackProposals(ctx, proposals, input.reason);
      const ids = proposals.map(({ id }) => id);
      ctx.record({ kind: 'playbook_version', id: next.id, name: nameOf(next) });
      ctx.audit({
        reason: input.reason,
        details: {
          product_type: from.product_type,
          before_version: from.version,
          after_version: next.version,
          rolled_back_proposal_ids: ids,
          ended_shadow_run_ids: ended,
        },
      });
      return {
        version: await describeVersion(ctx, next.product_type, next.id),
        replaced: refOf(from),
        ended_shadow_run_ids: ended,
        rolled_back_proposal_ids: ids,
      };
    },
  },
});
