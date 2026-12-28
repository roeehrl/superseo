/** The tabs of a product, by the surfaces of its type. Chapter 18a section 2.2. */
import { addressOf } from '../define/address.ts';
import { type AppDefinition, screenOf } from '../define/app.ts';

export const productTabs = [
  { key: 'overview', screen: 'ProductOverview' },
  { key: 'profile', screen: 'ProductProfile' },
  { key: 'plan', screen: 'ProductPlan' },
  { key: 'campaigns', screen: 'Campaign' },
  { key: 'stores', screen: 'ProductStores', needs: 'stores' },
  { key: 'oss', screen: 'ProductOpenSource', needs: 'oss' },
  { key: 'search', screen: 'ProductSearch' },
  { key: 'answers', screen: 'ProductAIAnswers' },
  { key: 'communities', screen: 'ProductCommunities' },
  { key: 'assets', screen: 'ProductAssets' },
  { key: 'numbers', screen: 'ProductNumbers' },
] as const;
export type ProductTab = (typeof productTabs)[number];

const needOf = (tab: ProductTab): string | null => ('needs' in tab ? tab.needs : null);

/** Whether a product of this type has the tab. */
export const hasTab = (tab: ProductTab, surfaces: readonly string[]): boolean => {
  const need = needOf(tab);
  return need === null || surfaces.includes(need);
};

export const tabsOf = (app: AppDefinition, product: string, surfaces: readonly string[]) =>
  productTabs.flatMap((tab) => {
    const screen = screenOf(app, tab.screen);
    return screen === undefined || !hasTab(tab, surfaces)
      ? []
      : [{ ...tab, address: addressOf(screen, { product }) }];
  });

/** The page that a product opens while it is in onboarding (18a section 7). */
export const stepScreens = {
  learning: 'Onboard2Learning',
  profile: 'Onboard3Profile',
  plan: 'Onboard4Plan',
} as const;
