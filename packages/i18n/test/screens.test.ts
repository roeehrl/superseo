/** No user-facing text is written in a component (05 section 7). */
import { describe, expect, test } from 'vitest';
import { literalTextIn, read, sourceFiles } from './scan.ts';

describe('screens', () => {
  test('take their text from the catalog', () => {
    const screens = sourceFiles().filter((path) => path.endsWith('.tsx'));
    expect(screens.flatMap((path) => literalTextIn(path, read(path)))).toEqual([]);
  }, 30_000);

  test('a text written in a component is found', () => {
    const screen = `
      export const A = () => (
        <View accessibilityLabel="Approvals" testID="approvals">
          <Text>Waiting</Text>
          <Text>{'Sent back'}</Text>
          <Input placeholder={'Search'} name="q" />
          <Text> · </Text>
          <Text>{t('urgency.stop')}</Text>
          <Link>SuperSEO</Link>
        </View>
      );`;
    expect(literalTextIn('a.tsx', screen).map((line) => line.split(': ')[1])).toEqual([
      '"Approvals"',
      '"Waiting"',
      '"Sent back"',
      '"Search"',
    ]);
  });
});
