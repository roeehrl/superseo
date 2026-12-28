/** Which version of a layer is in force: a tested draft, or one that was in force before. Chapter 16 section 8. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/instruction';
import type { ReadContext, WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  currentOf,
  type FoundVersion,
  findVersion,
  holdVersion,
  layerName,
  productOf,
  putInForce,
  refuseConflicts,
  showVersion,
  testOf,
  wordsOfChange,
  wordsOfTest,
} from '../../../domain/instructions/index.ts';

const nameOf = ({ layer, version }: FoundVersion): string =>
  `${layerName(layer)}, version ${version.version}`;
const underWay = 'Runs that start after it use it, and runs under way finish on the version they began with.';

async function checkDraft(ctx: ReadContext, { version, versions }: FoundVersion): Promise<void> {
  if (version.state === 'current') return;
  if (version.state === 'superseded') {
    throw refuse.state(
      'superseded',
      'It was in force before, so a rollback makes it current again.',
      'instruction.rollback',
    );
  }
  if (version.author_kind === 'lesson') {
    throw version.lesson_state === 'proposed'
      ? refuse.state(
          'the draft of a lesson',
          'Accepting the lesson is what makes it current.',
          'lesson.accept',
        )
      : refuse.state(
          'the draft of a lesson',
          'The lesson was decided without it. Save the rule as a change of your own.',
          'instruction.save',
        );
  }
  // The rulebook and the locked layers may have changed since it was saved.
  await refuseConflicts(ctx, version.items, currentOf(versions)?.items ?? []);
}

function checkEarlier({ version }: FoundVersion): void {
  if (version.state === 'draft' || version.made_current_at === null) {
    throw refuse.state(
      'a draft',
      'It was never in force, so an admin makes it current.',
      'instruction.activate',
    );
  }
}

/** Puts it in force, or says that it is already. */
async function serve(ctx: WriteContext, found: FoundVersion) {
  const { layer, versions, version } = found;
  ctx.record({
    kind: 'instruction_version',
    id: version.id,
    name: nameOf(found),
    product_id: productOf(layer),
  });
  if (version.state === 'current') ctx.unchanged();
  else {
    await putInForce(ctx, layer, versions, version);
    ctx.audit({
      details: {
        instruction_id: layer.id,
        before_version: currentOf(versions)?.version ?? null,
        after_version: version.version,
        test: testOf(version)?.state ?? 'not_tested',
      },
    });
  }
  return showVersion(ctx, layer, version.id);
}

export default mainPart(contracts, {
  'instruction.activate': {
    async would(ctx, { version_id }) {
      const found = await findVersion(ctx, version_id);
      await checkDraft(ctx, found);
      const { version, versions } = found;
      if (version.state === 'current') return { what: `${nameOf(found)}, is current already.` };
      const current = currentOf(versions);
      return {
        what: [
          `${nameOf(found)}, would be current.`,
          await wordsOfTest(ctx, version, current),
          wordsOfChange(current, version),
          underWay,
        ].join(' '),
      };
    },
    async run(ctx, { version_id }) {
      const found = await holdVersion(ctx, version_id);
      await checkDraft(ctx, found);
      return serve(ctx, found);
    },
  },

  'instruction.rollback': {
    async would(ctx, { version_id }) {
      const found = await findVersion(ctx, version_id);
      checkEarlier(found);
      const { version, versions } = found;
      if (version.state === 'current') return { what: `${nameOf(found)}, is current already.` };
      return {
        what: [
          `${nameOf(found)}, would be current again.`,
          wordsOfChange(currentOf(versions), version),
          underWay,
        ].join(' '),
      };
    },
    async run(ctx, { version_id }) {
      const found = await holdVersion(ctx, version_id);
      if (found.layer.layer === 'organization') ctx.needRole('admin');
      checkEarlier(found);
      return serve(ctx, found);
    },
  },
});
