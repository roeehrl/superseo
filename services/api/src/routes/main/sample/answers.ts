/** The answers, what they name and what they cite. Chapter 10 sections 5 and 7. */
import { answerEngines } from '@superseo/api-contract/manifest/metrics';
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/sample';
import { mainPart } from '../../../declare.ts';
import { mostRowsInFile, rowsAsFile } from '../../../domain/org_data/rows-file.ts';
import {
  checkSource,
  getSample,
  getShares,
  getSource,
  listNamed,
  listSamples,
  listSources,
  rounded,
  sourceRows,
  updateNamed,
} from '../../../domain/samples/index.ts';

export const answers = mainPart(contracts, {
  'sample.list': { run: listSamples },
  'sample.get': { run: (ctx, input) => getSample(ctx, input.sample_id) },
  'sample.share': { run: getShares },
  'sample.source_list': { run: listSources },
  'sample.source_get': { run: getSource },
  'sample.source_check': { run: (ctx, input) => checkSource(ctx, input.source_id) },

  'sample.source_export': {
    async run(ctx, { format, ...filter }) {
      const rows = (await sourceRows(ctx, filter)).slice(0, mostRowsInFile + 1);
      const ofEngine = ({ key }: { key: string }) => ({
        key: `answers_${key}`,
        of: ({ byEngine }: (typeof rows)[number]) => byEngine.get(key) ?? 0,
      });
      return rowsAsFile(ctx, {
        name: 'cited-sources',
        format,
        columns: [
          { key: 'id', of: ({ source }) => source.id },
          { key: 'url', of: ({ source }) => source.url },
          { key: 'host', of: ({ source }) => source.host },
          { key: 'kind', of: ({ source }) => source.kind },
          { key: 'names_us', of: ({ source }) => source.names_us },
          { key: 'checked_at', of: ({ source }) => source.checked_at },
          { key: 'way_in', of: ({ source }) => source.way_in },
          { key: 'place', of: ({ source }) => source.venue_name },
          { key: 'answers_citing', of: ({ count }) => count },
          { key: 'answers', of: ({ base }) => base },
          { key: 'share', of: ({ count, base }) => (base === 0 ? null : rounded(count / base)) },
          { key: 'is_gap', of: ({ is_gap }) => is_gap },
          ...answerEngines.map(ofEngine),
          { key: 'first_round', of: ({ rounds }) => rounds.from },
          { key: 'last_round', of: ({ rounds }) => rounds.to },
        ],
        rows,
      });
    },
  },

  'sample.named_list': { run: listNamed },
  'sample.named_update': { run: updateNamed },

  'sample.verdict_set': {
    async run(ctx, { sample_id, named, named_first, note }) {
      if (!named && named_first) {
        throw refuse.invalid('named_first', 'An answer cannot name the product first without naming it.');
      }
      const sample = await ctx.trx
        .selectFrom('samples')
        .select(['id', 'product_id', 'kind', 'named', 'named_first', 'named_by'])
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', sample_id)
        .forUpdate()
        .executeTakeFirst();
      if (sample === undefined) throw refuse.notFound('sample');
      ctx.inScope(sample.product_id);
      if (sample.kind !== 'ai_answer') {
        throw refuse.invalid('sample_id', 'Only an AI answer has a named verdict.');
      }
      ctx.record({ kind: 'sample', id: sample.id, product_id: sample.product_id });
      if (sample.named === named && sample.named_first === named_first && sample.named_by === 'person') {
        ctx.unchanged();
      } else {
        await ctx.trx
          .updateTable('samples')
          .set({ named, named_first, named_by: 'person' })
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', sample.id)
          .execute();
        ctx.audit({
          ...(note === undefined ? {} : { reason: note }),
          details: { named, named_first, named_by: 'person' },
        });
      }
      return { sample_id: sample.id, named, named_first, named_by: 'person' as const };
    },
  },
});
