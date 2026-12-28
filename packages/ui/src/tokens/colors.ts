/**
 * Colour is information: chapter 17 section 3. Each role has a day and a night value, and the names here are the
 * names of that table. `test/tokens.test.ts` holds the two together. No other file holds a colour.
 */

export interface Colors {
  /** The page. */
  readonly paper: string;
  /** Bars, menus, wells. */
  readonly chart: string;
  /** Where content sits. */
  readonly card: string;
  readonly wash: string;
  readonly wash2: string;
  readonly line: string;
  readonly line2: string;
  readonly ink: string;
  readonly ink2: string;
  readonly ink3: string;
  /** A person is needed. The main action. Soundings. */
  readonly magenta: string;
  readonly magentaInk: string;
  readonly magentaWash: string;
  readonly onMagenta: string;
  /** An agent is acting. Links. */
  readonly sea: string;
  readonly seaInk: string;
  readonly seaWash: string;
  readonly onSea: string;
  /** Live, passed, healthy. */
  readonly fair: string;
  readonly fairWash: string;
  /** Waiting, due, flagged. */
  readonly watch: string;
  readonly watchWash: string;
  readonly watchFill: string;
  /** Failed, refused, removed. */
  readonly foul: string;
  readonly foulWash: string;
  /** Tags and chart areas. */
  readonly land: string;
  readonly shallows: string;
  /** What lies over the page behind a dialog. */
  readonly scrim: string;
  /** Under what floats, and nowhere else. */
  readonly shade: string;
  /** The agent bar of the admin app, whose colour is not that of the main app (18b section 4.6). */
  readonly administering: string;
  readonly onAdministering: string;
  /**
   * The colours of an agent's marks beside its own. None is the colour of a person's act, and none is that of a
   * state: a green mark does not say that something passed.
   */
  readonly markBlue: string;
  readonly markGreen: string;
  readonly markPurple: string;
  readonly markGrey: string;
  /** Text on each of the marks' colours. */
  readonly onMark: string;
  /**
   * The edge of a product's colour. The products' colours are the same in both themes (17 section 3), and two of
   * them are too dark to be seen on a dark card: by night a line around them is what stands out.
   */
  readonly productEdge: string;
}

export const day: Colors = {
  paper: '#F1F4F0',
  chart: '#F8FAF7',
  card: '#FFFFFF',
  wash: '#E8EDE7',
  wash2: '#DCE3DB',
  line: '#D3DAD2',
  line2: '#B4BEB5',
  ink: '#0C1A1D',
  ink2: '#38494B',
  ink3: '#586869',
  magenta: '#A51F78',
  magentaInk: '#7A1458',
  magentaWash: '#F5E1EE',
  onMagenta: '#FFFFFF',
  sea: '#1F47C7',
  seaInk: '#18379B',
  seaWash: '#E2E8FB',
  onSea: '#FFFFFF',
  fair: '#14734A',
  fairWash: '#DBF0E5',
  watch: '#855600',
  watchWash: '#FAEFD0',
  watchFill: '#EDB93B',
  foul: '#B0221A',
  foulWash: '#FAE3E0',
  land: '#F2E8C6',
  shallows: '#D9E9F2',
  scrim: 'rgba(12, 26, 29, 0.42)',
  shade: 'rgba(12, 26, 29, 0.2)',
  administering: '#EDB93B',
  onAdministering: '#0C1A1D',
  markBlue: '#17688F',
  markGreen: '#4B6B12',
  markPurple: '#6A3FA6',
  markGrey: '#4F5B66',
  onMark: '#FFFFFF',
  productEdge: 'transparent',
};

export const night: Colors = {
  paper: '#091114',
  chart: '#0D171B',
  card: '#111D22',
  wash: '#17262C',
  wash2: '#1F3138',
  line: '#22343B',
  line2: '#3A5058',
  ink: '#E5EDEB',
  ink2: '#B1C0BF',
  ink3: '#8A9DA2',
  magenta: '#EE74BF',
  magentaInk: '#F6A6D8',
  magentaWash: '#3A1630',
  onMagenta: '#22061A',
  sea: '#86A6FF',
  seaInk: '#AFC4FF',
  seaWash: '#16234A',
  onSea: '#08122E',
  fair: '#55CF92',
  fairWash: '#0F2E20',
  watch: '#F0C150',
  watchWash: '#33280B',
  watchFill: '#F0C150',
  foul: '#FF8073',
  foulWash: '#3B1512',
  land: '#2B2713',
  shallows: '#132833',
  scrim: 'rgba(3, 7, 9, 0.62)',
  shade: 'rgba(0, 0, 0, 0.5)',
  administering: '#F0C150',
  onAdministering: '#0C1A1D',
  markBlue: '#6FC3E8',
  markGreen: '#B7D36A',
  markPurple: '#C7A6F5',
  markGrey: '#9AA7B2',
  onMark: '#091114',
  productEdge: '#8A9DA2',
};

/** A dark block of code looks the same by day and by night. */
export const darkCode = {
  ground: '#0C1A1D',
  text: '#DDE7E5',
  key: '#F6A6D8',
  string: '#7EE0AE',
  comment: '#8A9DA2',
  name: '#AFC4FF',
  warning: '#F0C150',
} as const;

/**
 * The colours of products, the same in both themes. One marks a product's rows and calendar items, always beside
 * its name, and never means a state. The first three are those of chapter 17 section 3. The others go on from
 * them, clear of the magenta of a person and of the red of a fault, and a letter can be read on each.
 */
export const productColors = [
  '#C7641A',
  '#1F47C7',
  '#14734A',
  '#7A54C9',
  '#0F7F8C',
  '#7C7415',
  '#96603C',
  '#5B7391',
  '#4A8226',
  '#99588C',
] as const;
export type ProductColor = (typeof productColors)[number];

/** The letter on a product's colour. White is too weak on the orange. */
export const onProduct = (color: ProductColor): string => (color === '#C7641A' ? '#060B0D' : '#FFFFFF');

/**
 * The colour of a product by its place among all products of the organization in the order in which they were
 * made, from 0, the archived ones counted. So a product keeps its colour when another one comes or goes.
 */
export const productColor = (place: number): ProductColor =>
  productColors[
    ((place % productColors.length) + productColors.length) % productColors.length
  ] as ProductColor;
