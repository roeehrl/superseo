/** What stands still, said on every page under the top bar. Chapter 18a section 3. */
import { Link, Text, useTheme } from '@superseo/ui';
import { View } from 'react-native';
import { addressOf } from '../define/address.ts';
import { screenOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { useMainRead } from './reads.ts';
import { useFrameWords } from './words.ts';

const pauses = { events: ['pause.*'] } as const;

const pauseLabels = {
  agents: 'shell.pause.agents',
  outbound: 'shell.pause.outbound',
} as const;

export function PauseLine({ product }: { product: { readonly id: string; readonly name: string } | null }) {
  const { app, words } = useEngine();
  const { colors, width } = useTheme();
  const { t } = useFrameWords();
  const organization = useMainRead('org.get', {}, { events: ['pause.*'] });
  // The list says that a product is paused, and only its own record says by whom.
  const own = useMainRead('product.get', product === null ? null : { product_id: product.id }, pauses);
  const lines: { key: string; text: string }[] = [];
  if (organization.state === 'ready') {
    const { pauses: held, platform_stops } = organization.data;
    for (const key of ['agents', 'outbound'] as const) {
      const { is_on, changed_by, changed_at } = held[key];
      if (!is_on) continue;
      lines.push({
        key,
        text: t(pauseLabels[key], {
          who: changed_by?.name ?? t('records.somebody'),
          when: changed_at === null ? '' : words.format.dateTime(changed_at),
        }),
      });
    }
    // Nobody of the organization can lift these, so what holds is said and no way to lift it.
    for (const { stops, what, since } of platform_stops)
      lines.push({
        key: `platform-${stops}`,
        text: t(since === null ? 'shell.pause.platform_always' : 'shell.pause.platform', {
          what,
          when: since === null ? '' : words.format.dateTime(since),
        }),
      });
  }
  if (own.state === 'ready' && own.data.pause !== null && product !== null)
    lines.push({
      key: 'product',
      text: t('shell.pause.product', {
        who: own.data.pause.by?.name ?? t('records.somebody'),
        product: product.name,
        when: words.format.dateTime(own.data.pause.at),
      }),
    });
  if (lines.length === 0) return null;
  // On a phone what stands still is on the Status tab, where a pause is also ended (18b section 6.7).
  const isPhone = width === 'phone';
  const control = screenOf(app, isPhone ? 'Agents' : 'Control');
  return (
    <View
      role="status"
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 8,
        backgroundColor: colors.watchWash,
        borderBottomWidth: 1,
        borderColor: colors.line,
      }}
    >
      <View style={{ flex: 1, minWidth: 220, gap: 2 }}>
        {lines.map(({ key, text }) => (
          <Text key={key} size="small">
            {text}
          </Text>
        ))}
      </View>
      {control === undefined ? null : (
        <Link href={addressOf(control)} anchor="pause-control">
          {t(isPhone ? 'shell.pause.open_status' : 'shell.pause.open')}
        </Link>
      )}
    </View>
  );
}
