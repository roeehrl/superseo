/** The tracked search queries. Chapter 09 sections 3 and 7. */
import contracts from '@superseo/api-contract/ops/main/sample';
import { mainPart } from '../../../declare.ts';
import { addQuery, listQueries, removeQuery } from '../../../domain/samples/index.ts';

export const queries = mainPart(contracts, {
  'sample.tracked_query_list': { run: listQueries },
  'sample.tracked_query_add': { run: addQuery },
  'sample.tracked_query_remove': { run: (ctx, input) => removeQuery(ctx, input.tracked_query_id) },
});
