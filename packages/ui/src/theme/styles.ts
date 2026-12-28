import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';
import { useTheme } from './ThemeProvider.tsx';
import type { Theme } from './theme.ts';

/**
 * The styles of a piece, made once for each theme:
 *   const useStyles = createStyles((theme) => ({ box: { backgroundColor: theme.colors.card } }));
 */
export function createStyles<Styles extends Record<string, ViewStyle | TextStyle>>(
  make: (theme: Theme) => Styles,
): () => Styles {
  const made = new WeakMap<Theme, Styles>();
  return function useStyles() {
    const theme = useTheme();
    const found = made.get(theme);
    if (found !== undefined) return found;
    const styles = StyleSheet.create(make(theme)) as Styles;
    made.set(theme, styles);
    return styles;
  };
}
