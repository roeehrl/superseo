/** Check 4: rules that code can test on the text, the markup or the change set. No setting turns one off. */
import { type CheckInput, ownNames, partsOf } from '../input.ts';
import { finding } from '../result.ts';
import { mailRules } from '../rules/mail.ts';
import { siteRules } from '../rules/site.ts';
import { storeRules } from '../rules/store.ts';
import {
  demoData,
  hiddenText,
  inventedProof,
  linkHosts,
  linkTrade,
  oneLink,
  ratingMarkup,
  reviewIncentive,
  selfBestList,
  textForModels,
  voteAsk,
} from '../rules/text.ts';

export function checkMechanical(input: CheckInput) {
  const parts = partsOf(input);
  return finding(
    'mechanical',
    [
      ...inventedProof(input, parts),
      ...selfBestList(input, parts),
      ...ratingMarkup(input),
      ...textForModels(input, parts),
      ...reviewIncentive(parts, ownNames(input)),
      ...voteAsk(parts, ownNames(input)),
      ...linkTrade(parts),
      ...linkHosts(input),
      ...oneLink(input),
      ...hiddenText(input, parts),
      ...demoData(input),
      ...storeRules(input),
      ...(input.surface === 'site' ? siteRules(input) : []),
      ...mailRules(input),
    ],
    {
      surface: input.surface,
      untried_tool_pages: Object.entries(input.site?.tool_results ?? {})
        .filter(([, result]) => result === 'could_not_check')
        .map(([path]) => path),
    },
  );
}
