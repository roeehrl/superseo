/** What the parts of the overview share: how a number and its change are said, and the page behind a surface. */
import { type DataOf, type ParamsOf, screenHooks, useWords } from '@superseo/screens/define';
import { changeForm, isChange } from '@superseo/ui/charts';

const { useGo } = screenHooks('ProductOverview');

export type Overview = DataOf<'main', 'product.get'>;
export type SurfaceReading = Overview['readings'][number];
export type Surface = SurfaceReading['surface'];
export type Value = SurfaceReading['readings'][number];
export type Window = ParamsOf<'ProductOverview'>['window'];

/** Two dates as an operation takes them. A named window is the same word in both. */
export const askedWindow = (window: Window): string => window.replace('..', '_');

export const surfaceWords = {
  search: 'productOverview.surface.search',
  answers: 'productOverview.surface.answers',
  stores: 'productOverview.surface.stores',
  oss: 'productOverview.surface.oss',
  communities: 'productOverview.surface.communities',
  outreach: 'productOverview.surface.outreach',
  site: 'productOverview.surface.site',
} as const satisfies Record<Surface, string>;

const isSurface = (surface: string): surface is Surface => Object.hasOwn(surfaceWords, surface);

/** The name of a surface, also of the two engines that bring nobody: measuring and knowing. */
export function useSurfaceName(): (surface: string) => string {
  const { t } = useWords();
  return (surface) =>
    isSurface(surface)
      ? t(surfaceWords[surface])
      : t(surface === 'measure' ? 'productOverview.surface.measure' : 'productOverview.surface.knowledge');
}

/** Where a surface has its own page. What has none is read among the numbers of the product. */
export function useSurfacePage(product: string, window: Window): (surface: string) => string {
  const go = useGo();
  return (surface) => {
    switch (surface) {
      case 'search':
        return go.to('ProductSearch', { product, window });
      case 'answers':
        return go.to('ProductAIAnswers', { product, window });
      case 'stores':
        return go.to('ProductStores', { product, window });
      case 'oss':
        return go.to('ProductOpenSource', { product });
      case 'communities':
        return go.to('ProductCommunities', { product });
      case 'outreach':
        return go.to('Leads', { product });
      default:
        return go.to('ProductNumbers', { product, window });
    }
  };
}

export interface Moved {
  readonly before: number | null;
  /** "+8%" where both windows hold enough, and "+19" where one does not (15 section 11.1). */
  readonly says: string | null;
  /** Whether it may be called a change. Null: it may not. */
  readonly isUp: boolean | null;
}

/** Those that are better when they are lower: a place in the results, and people who leave. */
const lowerIsBetter = new Set([
  'search.position',
  'search.rank',
  'store.rank',
  'cws.uninstalls',
  'ops.request_wait_hours',
]);

export function useNumbers() {
  const { t, format } = useWords();

  const signed = (difference: number) =>
    format.number(difference, { signDisplay: 'exceptZero', maximumFractionDigits: 1 });
  const signedShare = (share: number) =>
    format.number(share, { style: 'percent', maximumFractionDigits: 0, signDisplay: 'exceptZero' });

  /** The value as it reads. Null: there is none, and its state says why. */
  const say = ({ value, text, unit, count, base, low, high }: Value): string | null => {
    if (value === null)
      return count !== null && base !== null && base > 0
        ? t('productOverview.number.of', { part: format.number(count), base: format.number(base) })
        : text;
    if (unit === 'yes_no' && base !== null)
      return t('productOverview.number.of', { part: format.number(value), base: format.number(base) });
    if (unit === 'share' || unit === 'rate' || unit === 'share_band')
      return low === null || high === null
        ? format.percent(value, 1)
        : format.shareWithRange(value, low, high);
    return format.number(value, { maximumFractionDigits: 1 });
  };

  /** How one value moved against the window before. */
  const movedOf = ({ metric, unit, previous, percent_change, difference, change }: Value): Moved => {
    const isShare = unit === 'share' || unit === 'rate';
    const isUp = change === 'up' ? true : change === 'down' ? false : null;
    return {
      before: previous,
      says:
        difference === null
          ? null
          : isShare
            ? t('productOverview.number.points', { points: signed(difference * 100) })
            : percent_change === null
              ? signed(difference)
              : signedShare(percent_change),
      isUp: isUp === null ? null : lowerIsBetter.has(metric) ? !isUp : isUp,
    };
  };

  /** How a surface moved. Several stores are added up, as their petal is. */
  const surfaceMoved = ({ value, readings }: SurfaceReading): Moved => {
    const [only] = readings;
    if (only !== undefined && readings.length === 1) return movedOf(only);
    const before = readings.reduce<number | null>(
      (sum, { previous }) => (sum === null || previous === null ? null : sum + previous),
      0,
    );
    if (value === null || before === null || readings.length === 0)
      return { before: null, says: null, isUp: null };
    const form = changeForm(value, before);
    return {
      before,
      says: form.form === 'count' ? signed(form.difference) : signedShare(form.share),
      isUp: isChange(value, before) ? value > before : null,
    };
  };

  return { say, movedOf, surfaceMoved };
}
