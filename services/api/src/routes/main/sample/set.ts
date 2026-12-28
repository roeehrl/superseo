/** The prompt set, its prompts and its release. Chapter 10 section 5.1. */
import contracts, { promptSetPayloadSchema } from '@superseo/api-contract/ops/main/sample';
import { mainPart, person } from '../../../declare.ts';
import {
  addPrompt,
  askRelease,
  getPrompt,
  getSet,
  listPrompts,
  releaseSet,
  retirePrompt,
} from '../../../domain/samples/index.ts';

export const set = mainPart(contracts, {
  'sample.set_get': { run: getSet },
  'sample.prompt_list': { run: listPrompts },
  'sample.prompt_get': { run: getPrompt },
  'sample.prompt_add': { run: addPrompt },
  'sample.prompt_retire': { run: (ctx, input) => retirePrompt(ctx, input.prompt_id) },
  'sample.set_release': person({
    payload: promptSetPayloadSchema,
    acts_on: (_ctx, input: { product_id: string }) => ({ product_id: input.product_id }),
    request: askRelease,
    run: releaseSet,
  }),
});
