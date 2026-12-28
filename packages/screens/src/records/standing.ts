/** What a standing approval is called, in every list and on its own page. Chapter 28 section 2. */
import type { StandingKind } from '@superseo/api-contract/manifest/standing-kinds';
import { standingKindWord } from '@superseo/i18n';
import { useFrameWords } from '../shell/words.ts';

export interface StandingNamed {
  readonly kind: StandingKind;
  /** Null: the product is gone. */
  readonly product: { readonly name: string } | null;
  /** Null: its kind names no place, as the listings in directories do. */
  readonly place: { readonly name: string } | null;
}

/** "Posts through the API, hopsesh in Bluesky". */
export function useStandingName(): (one: StandingNamed) => string {
  const { t, locale } = useFrameWords();
  return ({ kind, product, place }) => {
    const said = {
      kind: standingKindWord(locale, kind),
      product: product?.name ?? t('records.product_gone'),
    };
    return place === null
      ? t('records.standing_anywhere', said)
      : t('records.standing_in', { ...said, place: place.name });
  };
}
