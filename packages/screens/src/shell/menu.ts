/**
 * The side menu, made from the screen list: what stands in it, in which group, and which item is lit. Chapter 18a
 * section 2.1 for the main app, chapter 18b section 5.0 for the admin app.
 */
import type { MenuGroup } from '@superseo/i18n';
import type { IconName } from '@superseo/ui';
import { addressOf } from '../define/address.ts';
import { type AppDefinition, type ScreenInfo, screenOf } from '../define/app.ts';
import type { CountKey } from './counts.ts';
import type { Product } from './products.ts';

interface Entry {
  readonly screen: string;
  readonly icon: IconName;
  readonly count?: CountKey;
  /** The count is a person's work now, and is magenta. */
  readonly isHot?: true;
  /** It opens several screens, and is called by this word. */
  readonly holds?: { readonly name: 'shell.menu.ai'; readonly screens: readonly string[] };
}
interface Group {
  readonly key: MenuGroup;
  readonly entries: readonly Entry[];
}

const mainMenu: readonly Group[] = [
  {
    key: 'work',
    entries: [
      { screen: 'Main', icon: 'home' },
      { screen: 'Approvals', icon: 'approve', count: 'approvals', isHot: true },
      { screen: 'Inbox', icon: 'inbox', count: 'inbox' },
      { screen: 'Calendar', icon: 'calendar' },
      { screen: 'Chats', icon: 'chat' },
      { screen: 'WeeklyReview', icon: 'compass' },
    ],
  },
  { key: 'products', entries: [{ screen: 'Products', icon: 'box' }] },
  {
    key: 'reach',
    entries: [
      { screen: 'Opportunities', icon: 'radar', count: 'opportunities' },
      { screen: 'Placements', icon: 'pin' },
      { screen: 'Leads', icon: 'idcard' },
      { screen: 'Sequences', icon: 'send' },
      { screen: 'Rulebook', icon: 'book' },
    ],
  },
  {
    key: 'measure',
    entries: [
      { screen: 'Numbers', icon: 'chart' },
      { screen: 'Insights', icon: 'bulb', count: 'insights' },
    ],
  },
  {
    key: 'agents',
    entries: [
      { screen: 'Agents', icon: 'bot' },
      { screen: 'Runs', icon: 'pulse' },
      { screen: 'Knowledge', icon: 'library' },
    ],
  },
  {
    key: 'setup',
    entries: [
      { screen: 'Connections', icon: 'plug' },
      { screen: 'Accounts', icon: 'screen' },
      { screen: 'Control', icon: 'shield' },
      { screen: 'Settings', icon: 'sliders' },
    ],
  },
];

/** The three screens behind the one item "AI". */
export const aiScreens = ['AdminAI', 'AdminRoutes', 'AdminEvaluations'] as const;

const adminMenu: readonly Group[] = [
  {
    key: 'platform',
    entries: [
      { screen: 'AdminOperations', icon: 'pulse' },
      { screen: 'AdminCustomers', icon: 'building' },
      { screen: 'AdminAbuse', icon: 'shield', count: 'abuse', isHot: true },
      { screen: 'AdminSupport', icon: 'eye' },
    ],
  },
  {
    key: 'intelligence',
    entries: [
      { screen: 'AdminAI', icon: 'cpu', holds: { name: 'shell.menu.ai', screens: aiScreens } },
      { screen: 'AdminInstructions', icon: 'layers' },
      { screen: 'AdminKnowledge', icon: 'library', count: 'knowledge' },
      { screen: 'AdminRulebook', icon: 'book' },
    ],
  },
  {
    key: 'plumbing',
    entries: [
      { screen: 'AdminConnectors', icon: 'plug' },
      { screen: 'AdminRunners', icon: 'server' },
      { screen: 'AdminRecords', icon: 'history' },
    ],
  },
];

export interface MenuEntry {
  readonly key: string;
  readonly address: string;
  readonly isCurrent: boolean;
  readonly icon: IconName | null;
  /** A screen by its name, or a product, which has its own name and colour. */
  readonly of:
    | { readonly kind: 'screen'; readonly screen: string }
    | { readonly kind: 'word'; readonly word: 'shell.menu.ai' }
    | { readonly kind: 'product'; readonly name: string; readonly place: number };
  readonly count: CountKey | null;
  readonly isHot: boolean;
}
export interface MenuPart {
  readonly key: MenuGroup;
  readonly entries: readonly MenuEntry[];
}

/** The screen and all that it is part of: a draft lights Approvals, one prompt lights AI answers. */
export function familyOf(app: AppDefinition, screen: ScreenInfo | null): readonly string[] {
  const names: string[] = [];
  for (let at = screen; at !== null && !names.includes(at.name); ) {
    names.push(at.name);
    at = at.parent === null ? null : (screenOf(app, at.parent) ?? null);
  }
  return names;
}

export interface MenuOf {
  readonly app: AppDefinition;
  readonly mode: 'simple' | 'power';
  readonly screen: ScreenInfo | null;
  readonly products: readonly Pick<Product, 'key' | 'name' | 'place'>[];
  /** The key of the product that is open. */
  readonly product: string | null;
}

export function menuOf({ app, mode, screen, products, product }: MenuOf): readonly MenuPart[] {
  const family = familyOf(app, screen);
  const overview = screenOf(app, 'ProductOverview');
  const shows = (name: string) => {
    const found = screenOf(app, name);
    return found !== undefined && (!found.power_mode || mode === 'power') ? found : null;
  };
  return (app.server === 'main' ? mainMenu : adminMenu)
    .map(({ key, entries }) => ({
      key,
      entries: [
        ...(key === 'products' && overview !== undefined
          ? products.map((one) => ({
              key: `product-${one.key}`,
              address: addressOf(overview, { product: one.key }),
              isCurrent: one.key === product,
              icon: null,
              of: { kind: 'product' as const, name: one.name, place: one.place },
              count: null,
              isHot: false,
            }))
          : []),
        ...entries.flatMap(({ screen: name, icon, count, isHot, holds }): MenuEntry[] => {
          const found = shows(name);
          if (found === null) return [];
          const lit = holds?.screens ?? [name];
          return [
            {
              key: name,
              address: addressOf(found),
              // A product that is open is lit by itself.
              isCurrent: product === null && family.some((one) => lit.includes(one)),
              icon,
              of: holds === undefined ? { kind: 'screen', screen: name } : { kind: 'word', word: holds.name },
              count: count ?? null,
              isHot: isHot === true,
            },
          ];
        }),
      ],
    }))
    .filter(({ entries }) => entries.length > 0);
}

/**
 * The pages that belong together and have no item of their own, as tabs over each of them. In Simple mode the ways
 * to the pages of Power are not shown, but the page that is open is always among them.
 */
const related: readonly (readonly string[])[] = [
  ['Settings', 'Notifications', 'AgentLogins', 'Data', 'Operations', 'AccessLog'],
  ['Agents', 'Instructions', 'Control', 'Diagrams'],
  ['Knowledge', 'Lessons'],
  aiScreens,
];
export function relatedOf(
  app: AppDefinition,
  mode: 'simple' | 'power',
  screen: ScreenInfo | null,
): readonly ScreenInfo[] {
  const names = related.find((list) => screen !== null && list.includes(screen.name)) ?? [];
  const found = names
    .flatMap((name) => screenOf(app, name) ?? [])
    .filter((one) => !one.power_mode || mode === 'power' || one.name === screen?.name);
  return found.length > 1 ? found : [];
}
