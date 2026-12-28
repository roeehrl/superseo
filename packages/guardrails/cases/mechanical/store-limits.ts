/** One text over and one at each limit of `storeListingRules`, made from the manifest, so that none is left out. */
import { storeListingRules } from '@superseo/api-contract/manifest/guardrails';
import type { CheckInput } from '../../src/input.ts';
import { type Case, change, listing, playListing, reviewReply, text } from '../given.ts';

type StoreKey = (typeof storeListingRules)[number]['key'];

const chromeListing: CheckInput = change(listing, {
  version: {
    fields: {
      name: 'Pad: PDF Reader',
      summary: 'Notes beside every page',
      subtitle: undefined,
      description: undefined,
      keywords: undefined,
    },
  },
  venue: { network: 'chrome_web_store', name: 'Chrome Web Store', hosts: ['chromewebstore.google.com'] },
  store: { store: 'chrome_web_store' },
});
const baseOf: Readonly<Record<StoreKey, CheckInput>> = {
  app_store: listing,
  google_play: playListing,
  chrome_web_store: chromeListing,
};

/** So many characters of words that no rule minds: each one is another word, and none is on the listing. */
function filler(characters: number): string {
  const letters = 'bcdfghjklmnpqrstvwxz';
  let made = 'Lorem';
  for (let at = 0; made.length < characters; at += 1) {
    const [a, b, c] = [at % 20, Math.floor(at / 20) % 20, Math.floor(at / 400) % 20];
    made += `${at % 7 === 6 ? '. ' : ' '}${letters[a]}o${letters[b]}u${letters[c]}`;
  }
  return made.slice(0, characters).replace(/[ .]$/, 'x');
}
/** The same for Apple's keywords, which take no spaces. */
const keywords = (characters: number): string =>
  filler(characters).replace(/[. ]+/g, ',').padEnd(characters, 'x');

function put(store: StoreKey, field: string, size: number, isCount: boolean): CheckInput {
  if (field === 'review_reply') return change(reviewReply, { version: { body: filler(size) } });
  const value = isCount
    ? Array.from({ length: size }, (_, at) => `${at}.png`)
    : field === 'keywords'
      ? keywords(size)
      : filler(size);
  return change(baseOf[store], { version: { fields: { [field]: value } } });
}

export interface LimitCase {
  readonly store: StoreKey;
  readonly field: string;
  readonly triggers: readonly Case[];
  readonly passes: readonly Case[];
}

export const storeLimits: readonly LimitCase[] = storeListingRules.flatMap(({ key: store, fields }) =>
  fields.map((given) => {
    const { field, characters_least, characters_most, count_most } = given as {
      field: string;
      characters_least?: number;
      characters_most?: number;
      count_most?: number;
    };
    const triggers: Case[] = [];
    const passes: Case[] = [];
    const add = (into: Case[], size: number, isCount: boolean) =>
      into.push(
        text(
          `${store}, ${field}: ${size}${isCount ? ' files' : ' characters'}`,
          put(store, field, size, isCount),
        ),
      );
    for (const [limit, step, isCount] of [
      [characters_most, 1, false],
      [characters_least, -1, false],
      [count_most, 1, true],
    ] as const) {
      if (limit === undefined) continue;
      add(triggers, limit + step, isCount);
      add(passes, limit, isCount);
    }
    return { store, field, triggers, passes };
  }),
);
