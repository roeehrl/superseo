/** A draft of one of the organization's layers, and its run on the saved cases. Chapter 16 section 8. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/instruction';
import { mainPart } from '../../../declare.ts';
import {
  areSame,
  casesFor,
  changeItems,
  comparedWith,
  holdVersion,
  type ItemSource,
  insertDraft,
  layerKey,
  layerName,
  mayChangeInPlace,
  neededCases,
  openLayer,
  productOf,
  refuseConflicts,
  rewriteDraft,
  showVersion,
  startTest,
  testable,
  testOf,
  testRepeats,
  versionsOf,
} from '../../../domain/instructions/index.ts';

export default mainPart(contracts, {
  'instruction.save': {
    async run(ctx, input) {
      if (input.version !== undefined && input.from_version !== undefined) {
        throw refuse.invalid('from_version', 'A draft that you change further has its own beginning.');
      }
      if (input.layer === 'organization') ctx.needRole('admin');
      const layer = await openLayer(ctx, await layerKey(ctx, input));
      const versions = await versionsOf(ctx, layer);
      const find = (number: number) => {
        const found = versions.find(({ version }) => version === number);
        if (found === undefined) throw refuse.notFound('version of this layer');
        return found;
      };
      const current = versions.find(({ id }) => id === layer.current_version_id) ?? null;
      const draft = input.version === undefined ? null : find(input.version);
      if (draft !== null && draft.state !== 'draft') {
        throw refuse.state(
          draft.state,
          'Name it as `from_version`, and the change is kept as a new draft.',
          'instruction.save',
        );
      }
      const base = draft ?? (input.from_version === undefined ? current : find(input.from_version));
      const from = draft === null ? base : comparedWith(draft, versions);
      const source: ItemSource = { kind: ctx.who.login_id === null ? 'person' : 'coding_agent' };
      const items = changeItems(base?.items ?? [], input.items, {
        current: current?.items ?? [],
        newId: () => ctx.ids.next(),
        sourceOf: () => source,
      });
      // What somebody else wrote, or what was tested, stays as it was: the change is a version of its own.
      const inPlace = draft !== null && mayChangeInPlace(ctx, draft);
      if (!inPlace && areSame(items, base?.items ?? [])) {
        throw refuse.invalid('items', 'That is what the version says already. Say what changes.');
      }
      await refuseConflicts(ctx, items, base?.items ?? []);
      const note = input.note === '' ? (inPlace ? draft.note : '') : input.note;
      let saved: { id: string; version: number };
      if (inPlace) {
        saved = draft;
        if (areSame(items, draft.items) && note === draft.note) ctx.unchanged();
        else await rewriteDraft(ctx, draft, { items, from, note });
      } else {
        saved = await insertDraft(ctx, layer, versions, { items, from: base, note });
      }
      ctx.record({
        kind: 'instruction_version',
        id: saved.id,
        name: `${layerName(layer)}, version ${saved.version}`,
        product_id: productOf(layer),
      });
      ctx.audit({
        details: {
          instruction_id: layer.id,
          version: saved.version,
          is_new: !inPlace,
          rules_changed: input.items.length,
        },
      });
      return showVersion(ctx, layer, saved.id);
    },
  },

  'instruction.test': {
    async run(ctx, input) {
      const { layer, versions, version } = await holdVersion(ctx, input.version_id);
      if (testOf(version)?.state === 'running') {
        throw refuse.state(
          'being tested',
          'Its result is kept with the version.',
          'instruction.version_list',
        );
      }
      const all = await casesFor(ctx, layer);
      const cases = testable(all).filter(({ task }) => input.task === undefined || task === input.task);
      if (cases.length === 0) {
        const saved = input.task === undefined ? all : all.filter(({ task }) => task === input.task);
        throw refuse.state(
          'not testable yet',
          `A test needs ${neededCases} saved cases of one task that reads this layer, and there ${saved.length === 1 ? 'is 1' : `are ${saved.length}`}${input.task === undefined ? ' in all' : ''}.`,
          'instruction.case_save',
        );
      }
      const against = versions.find(({ id }) => id === layer.current_version_id && id !== version.id);
      const cost = await startTest(
        ctx,
        version.id,
        against === undefined ? null : { id: against.id, version: against.version },
        cases,
      );
      ctx.record({
        kind: 'instruction_version',
        id: version.id,
        name: `${layerName(layer)}, version ${version.version}`,
        product_id: productOf(layer),
      });
      ctx.audit({
        details: { cases: cases.length, repeats: testRepeats, ...cost },
      });
      return showVersion(ctx, layer, version.id);
    },
  },
});
