import type { Colors } from '../tokens/colors.ts';

/** What a word or a small mark says by its colour. Whoever sets one says the same in words. */
export type Tone =
  'ink' | 'dim' | 'faint' | 'magenta' | 'sea' | 'fair' | 'watch' | 'foul' | 'onMagenta' | 'onSea' | 'onInk';

const roles: Record<Tone, keyof Colors> = {
  ink: 'ink',
  dim: 'ink2',
  faint: 'ink3',
  magenta: 'magentaInk',
  sea: 'seaInk',
  fair: 'fair',
  watch: 'watch',
  foul: 'foul',
  onMagenta: 'onMagenta',
  onSea: 'onSea',
  onInk: 'paper',
};

export const toneColor = (colors: Colors, tone: Tone): string => colors[roles[tone]];

/** The five states and the two voices of a chip, a note and a dot. */
export type State = 'plain' | 'fair' | 'watch' | 'foul' | 'sea' | 'magenta';

export function stateColors(colors: Colors, state: State): { ground: string; ink: string; mark: string } {
  switch (state) {
    case 'fair':
      return { ground: colors.fairWash, ink: colors.fair, mark: colors.fair };
    case 'watch':
      return { ground: colors.watchWash, ink: colors.watch, mark: colors.watchFill };
    case 'foul':
      return { ground: colors.foulWash, ink: colors.foul, mark: colors.foul };
    case 'sea':
      return { ground: colors.seaWash, ink: colors.seaInk, mark: colors.sea };
    case 'magenta':
      return { ground: colors.magentaWash, ink: colors.magentaInk, mark: colors.magenta };
    case 'plain':
      return { ground: colors.wash, ink: colors.ink2, mark: colors.ink3 };
  }
}
