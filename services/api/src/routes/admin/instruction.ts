import { type AgentTypeKey, agentType, instructionLayers } from '@superseo/api-contract/manifest/agents';
import { refuse } from '@superseo/api-contract/ops';
import contracts, { platformLayerKeys } from '@superseo/api-contract/ops/admin/instruction';
import { json } from '@superseo/db';
import type { ReadContext, WriteContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import { describeRuns, readRuns, runRows } from '../../domain/evaluations/comparisons.ts';
import { rollBackProposals } from '../../domain/evaluations/playbooks.ts';
import {
  approveProposals,
  areSame,
  type Change,
  changeItems,
  checkInstructionProposal,
  comparisonsAbout,
  differenceOf,
  diffInService,
  entryOf,
  layerOf,
  liveOf,
  nextRuleId,
  openPlatformLayer,
  type PlatformLayer,
  type PlatformRow,
  platformRows,
  platformVersionOf,
  putLayerInForce,
  readLayerWatch,
  readPromotedLayer,
  readRollbackOfLayer,
  type StoredItem,
  servedBefore,
  shadowsOf,
  showPlatformVersions,
  storedDiff,
  versionName,
} from '../../domain/instructions/index.ts';

const nameOf = ({ locked, agent_type }: PlatformLayer): string => {
  const of = agent_type === null ? '' : ` of ${agentType(agent_type).name}`;
  return `${entryOf({ layer: 'platform', locked }).name}${of}`;
};

const isReadBy = (type: AgentTypeKey) => (layer: PlatformLayer) =>
  layer.agent_type === null || layer.agent_type === type;

const ruleOf = ({ id, version, text, source }: StoredItem) => ({
  id,
  version,
  text,
  source: typeof source === 'string' ? source : null,
});

/** The run a draft stands on is what decides whether its words may still change. */
async function refuseTried(ctx: ReadContext, draft: PlatformRow): Promise<void> {
  const [run] = readRuns(
    await runRows(ctx)
      .where('e.id', '=', draft.eval_run_id ?? draft.id)
      .execute(),
  );
  if (run === undefined) return;
  if (run.finished_at === null) {
    throw refuse.state(
      'being compared',
      'Wait for the result, or leave the version out to keep the change as a new one.',
      'evaluation.run_get',
    );
  }
  throw refuse.state(
    'compared already',
    'What was compared stays as it was. Leave the version out to keep the change as a new one.',
    'instruction.draft_save',
  );
}

async function showOne(ctx: ReadContext, layer: PlatformLayer, id: string) {
  const versions = await platformRows(ctx, layer);
  const [shown] = await showPlatformVersions(
    ctx,
    layer.key,
    versions.filter((one) => one.id === id),
    versions,
  );
  if (shown === undefined) throw new Error(`The version ${id} of the layer was not kept`);
  return shown;
}

/** What runs read anew when `next` serves. */
async function wordsOf(ctx: ReadContext, { layer, versions, from, next }: Change): Promise<string[]> {
  const { added, rewritten, retired } = differenceOf(from?.items ?? [], next.items);
  const shadows = await shadowsOf(ctx, versions);
  const readers = layer.agent_type === null ? 'every agent' : `the ${agentType(layer.agent_type).name}`;
  return [
    `Runs of ${readers} that start after it read it${from === null ? '' : ` in the place of version ${from.version}`}. Rules added: ${added.length}, rewritten: ${rewritten.length}, retired: ${retired.length}.`,
    ...(shadows.length === 0 ? [] : ['The shadow run of this layer ends.']),
  ];
}

/** Two changes of one layer wait for each other here, before either is read. */
const hold = (ctx: WriteContext, key: PlatformLayer['key']) => openPlatformLayer(ctx, layerOf(key));

export default adminRoutes(contracts, {
  'instruction.list': {
    async run(ctx, { locked, agent_type }) {
      const wanted = platformLayerKeys
        .map(layerOf)
        .filter((layer) => locked === undefined || layer.locked === locked)
        .filter((layer) => agent_type === undefined || isReadBy(agent_type)(layer));
      const layers = [];
      for (const layer of wanted) {
        const versions = await platformRows(ctx, layer);
        const entry = entryOf({ layer: 'platform', locked: layer.locked });
        layers.push({
          layer: layer.key,
          number: entry.number,
          name: nameOf(layer),
          holds: entry.holds,
          locked: layer.locked,
          agent_type: layer.agent_type,
          changed_by_role: layer.locked ? ('owner' as const) : ('admin' as const),
          live_version: liveOf(versions)?.version ?? null,
          versions: await showPlatformVersions(ctx, layer.key, versions, versions),
        });
      }
      return {
        order: instructionLayers.map(({ number, name, holds, written_by, locked: isLocked, stored_as }) => ({
          number,
          name,
          holds,
          written_by,
          locked: isLocked,
          is_platform: stored_as === 'platform' || stored_as === 'playbook',
        })),
        layers,
      };
    },
  },

  'instruction.get': {
    async run(ctx, { layer: key, version, compare }) {
      const versions = await platformRows(ctx, layerOf(key));
      const row =
        version === undefined ? (liveOf(versions) ?? versions[0]) : platformVersionOf(versions, version);
      if (row === undefined) throw refuse.notFound('version of this layer');
      if (compare === row.version) {
        throw refuse.invalid('compare', 'Name another version than the one you read.');
      }
      const before =
        compare === undefined ? servedBefore(row, versions) : platformVersionOf(versions, compare);
      const [shown] = await showPlatformVersions(ctx, key, [row], versions);
      if (shown === undefined) throw new Error(`The version ${row.id} was not read`);
      const old = new Map((before?.items ?? []).map((item) => [item.id, item]));
      return {
        ...shown,
        read_against: before?.version ?? null,
        rules: row.items.map((item) => {
          const was = old.get(item.id);
          const isRewritten = was !== undefined && was.text !== item.text;
          return {
            ...ruleOf(item),
            change:
              was === undefined
                ? ('added' as const)
                : isRewritten
                  ? ('rewritten' as const)
                  : ('same' as const),
            before: isRewritten ? was.text : null,
          };
        }),
        retired: (before?.items ?? [])
          .filter(({ id }) => !row.items.some((one) => one.id === id))
          .map(ruleOf),
        comparisons: await describeRuns(ctx, await comparisonsAbout(ctx, row.id)),
        watch: await readLayerWatch(ctx, layerOf(key), row, versions),
      };
    },
  },

  'instruction.draft_save': {
    async run(ctx, input) {
      const { layer: key, note } = input;
      const layer = layerOf(key);
      // 24 section 5: a locked safety layer is the owner's, in a draft as when it goes live.
      if (layer.locked) ctx.needRole('owner');
      const instructionId = await openPlatformLayer(ctx, layer);
      const versions = await platformRows(ctx, layer);
      const live = liveOf(versions);
      const draft = input.version === undefined ? null : platformVersionOf(versions, input.version);
      if (draft !== null) {
        if (draft.state !== 'draft') {
          throw refuse.state(
            draft.state === 'current' ? 'live' : draft.state,
            'Leave the version out to keep the change as a new one.',
            'instruction.draft_save',
          );
        }
        await refuseTried(ctx, draft);
      }
      if (input.proposal_id !== undefined) await checkInstructionProposal(ctx, input.proposal_id);

      const base = draft ?? live;
      const items = changeItems(base?.items ?? [], input.items, {
        current: live?.items ?? [],
        newId: nextRuleId(key, versions),
        sourceOf: (change) => (change as { source?: string }).source,
      });
      const summary = input.summary ?? base?.summary ?? '';
      if (items.length === 0) {
        throw refuse.invalid(
          'items',
          'That leaves the layer without a rule. An agent reads it in every run.',
        );
      }
      if (layer.locked && summary === '') {
        throw refuse.invalid('summary', 'Write the closing rules too: every prompt ends with them.');
      }
      const served = live?.items ?? [];
      const isKept = served.some((item) =>
        items.some(({ id, text }) => id === item.id && text === item.text),
      );
      if (input.items.length > 0 && served.length > 1 && !isKept) {
        throw refuse.invalid(
          'items',
          'That leaves no rule of the live version as it is. A layer is changed one rule at a time and never rewritten whole.',
        );
      }
      const isAs = (row: PlatformRow | null) =>
        row !== null &&
        areSame(items, row.items) &&
        JSON.stringify(items.map(({ source }) => source ?? null)) ===
          JSON.stringify(row.items.map(({ source }) => source ?? null)) &&
        summary === row.summary;
      if (draft === null && isAs(live)) {
        throw refuse.invalid('items', 'Say what the new version changes: a rule or the summary.');
      }
      const proposalId = input.proposal_id ?? draft?.proposal_id ?? null;
      const id = draft?.id ?? ctx.ids.next();
      const version = draft?.version ?? (versions[0]?.version ?? 0) + 1;
      const values = {
        items: json([...items]),
        summary,
        note,
        diff: json(storedDiff(live, items)),
        proposal_id: proposalId,
        author_identity_id: ctx.who.identity_id,
      };
      if (draft === null) {
        await ctx.trx
          .insertInto('instruction_versions')
          .values({
            id,
            org_id: null,
            instruction_id: instructionId,
            version,
            author_kind: 'platform_admin',
            ...values,
            created_at: ctx.now,
          })
          .execute();
      } else if (isAs(draft) && note === draft.note && proposalId === draft.proposal_id) {
        ctx.unchanged();
      } else {
        await ctx.trx
          .updateTable('instruction_versions')
          .set(values)
          .where('org_id', 'is', null)
          .where('id', '=', id)
          .where('state', '=', 'draft')
          .execute();
      }
      ctx.record({ kind: 'instruction_version', id, name: versionName(key, version) });
      ctx.audit({
        reason: note,
        details: {
          layer: key,
          version,
          is_new: draft === null,
          rules_changed: input.items.length,
          proposal_id: proposalId,
        },
      });
      return showOne(ctx, layer, id);
    },
  },

  'instruction.promote': {
    async would(ctx, input) {
      const change = await readPromotedLayer(ctx, input);
      const { layer, next, isOverridden, proposals } = change;
      if (next.state === 'current') return { what: `Version ${next.version} is live already.` };
      return {
        what: [
          `Version ${next.version} of ${layer.key} would be live.`,
          ...(await wordsOf(ctx, change)),
          ...(isOverridden
            ? [
                `It goes live for the reason you gave, although its gate is not open: ${(await showOne(ctx, layer, next.id)).gate.why}.`,
              ]
            : []),
          ...(proposals.length === 0
            ? []
            : [
                `${proposals.length === 1 ? 'The proposal' : `The ${proposals.length} proposals`} behind it would be approved.`,
              ]),
        ].join(' '),
      };
    },
    async run(ctx, input) {
      await hold(ctx, input.layer);
      const change = await readPromotedLayer(ctx, input);
      const { layer, from, next, isOverridden } = change;
      ctx.record({ kind: 'instruction_version', id: next.id, name: versionName(layer.key, next.version) });
      if (next.state === 'current') {
        ctx.unchanged();
        return {
          version: await showOne(ctx, layer, next.id),
          replaced: null,
          ended_shadow_run_ids: [],
          rolled_back_proposal_ids: [],
          approved_proposal_ids: [],
        };
      }
      const reason = isOverridden ? (input.override_reason ?? null) : null;
      const ended = await putLayerInForce(ctx, change, {
        override_reason: reason,
        diff: diffInService(change),
      });
      const approved = await approveProposals(ctx, change.proposals, { versionId: next.id, reason });
      ctx.audit({
        ...(reason === null ? {} : { reason }),
        details: {
          layer: layer.key,
          before_version: from?.version ?? null,
          after_version: next.version,
          eval_run_id: next.eval_run_id,
          is_overridden: isOverridden,
          ended_shadow_run_ids: ended,
          approved_proposal_ids: approved,
        },
      });
      return {
        version: await showOne(ctx, layer, next.id),
        replaced: from?.version ?? null,
        ended_shadow_run_ids: ended,
        rolled_back_proposal_ids: [],
        approved_proposal_ids: approved,
      };
    },
  },

  'instruction.rollback': {
    async would(ctx, input) {
      const change = await readRollbackOfLayer(ctx, input.layer);
      const { from, next, proposals } = change;
      return {
        what: [
          `Version ${next.version} of ${input.layer} would be live again.`,
          ...(await wordsOf(ctx, change)),
          ...(proposals.length === 0
            ? []
            : [
                `${proposals.length === 1 ? 'One proposal' : `${proposals.length} proposals`} behind version ${from.version} would be rolled back.`,
              ]),
        ].join(' '),
      };
    },
    async run(ctx, input) {
      await hold(ctx, input.layer);
      const change = await readRollbackOfLayer(ctx, input.layer);
      const { layer, from, next, proposals } = change;
      const ended = await putLayerInForce(ctx, change);
      await rollBackProposals(ctx, proposals, input.reason);
      const ids = proposals.map(({ id }) => id);
      ctx.record({ kind: 'instruction_version', id: next.id, name: versionName(layer.key, next.version) });
      ctx.audit({
        reason: input.reason,
        details: {
          layer: layer.key,
          before_version: from.version,
          after_version: next.version,
          rolled_back_proposal_ids: ids,
          ended_shadow_run_ids: ended,
        },
      });
      return {
        version: await showOne(ctx, layer, next.id),
        replaced: from.version,
        ended_shadow_run_ids: ended,
        rolled_back_proposal_ids: ids,
        approved_proposal_ids: [],
      };
    },
  },
});
