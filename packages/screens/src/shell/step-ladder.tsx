/** The five steps of setting a product up, over each of them. A step that was reached is a link. */
import { Icon, Link, Row, Text, useTheme } from '@superseo/ui';
import { ScrollView, View } from 'react-native';
import { addressOf } from '../define/address.ts';
import type { ScreenInfo } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import type { Product } from './products.ts';
import { useFrameWords } from './words.ts';

/** How far the product is: a person may go back to a step, and not past the one it is at. */
export function reachedStep(product: Pick<Product, 'onboarding'> | null, open: number): number {
  if (product === null) return open;
  const at = product.onboarding === null ? 5 : { learning: 2, profile: 3, plan: 4 }[product.onboarding];
  return Math.max(at, open);
}

export function StepLadder({
  screen,
  product,
  notes,
}: {
  screen: ScreenInfo;
  product: Product | null;
  notes?: Readonly<Partial<Record<1 | 2 | 3 | 4 | 5, string>>> | undefined;
}) {
  const { app } = useEngine();
  const { colors, width } = useTheme();
  const { t } = useFrameWords();
  const now = screen.step ?? 0;
  const steps = app.screens
    .filter((one) => one.step !== null)
    .sort((one, other) => (one.step ?? 0) - (other.step ?? 0));
  const reached = reachedStep(product, now);
  // On desktop, share the available column and let longer labels wrap beside their badges.
  const ladder = (
    <View
      role="navigation"
      aria-label={t('shell.nav.steps')}
      style={{
        flexDirection: 'row',
        gap: width === 'wide' ? 16 : 12,
        paddingHorizontal: width === 'wide' ? 24 : 16,
        paddingVertical: 8,
      }}
    >
      {steps.map((one) => {
        const step = one.step ?? 0;
        const isNow = step === now;
        const label = t(`screen.${one.name}` as 'screen.Onboard1Register');
        const note = notes?.[step as 1 | 2 | 3 | 4 | 5];
        // The first step made the product. There is no going back to before it was there.
        const canOpen = !isNow && product !== null && step > 1 && step <= reached;
        return (
          <View
            key={one.name}
            {...(isNow ? { 'aria-current': 'step' as const } : {})}
            style={{ minHeight: 44, justifyContent: 'center', flexShrink: 1, minWidth: 0 }}
          >
            <Row gap={6}>
              <View
                style={{
                  flexShrink: 0,
                  width: 22,
                  height: 22,
                  borderRadius: 11,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderWidth: 1.5,
                  borderColor: isNow ? colors.magenta : colors.line2,
                }}
              >
                {step < now ? (
                  <Icon name="check" size={12} />
                ) : (
                  <Text size="small" tone={isNow ? 'ink' : 'faint'}>
                    {String(step)}
                  </Text>
                )}
              </View>
              <View style={{ gap: 2, flexShrink: 1, minWidth: 0 }}>
                {canOpen && product !== null ? (
                  <Link size="small" href={addressOf(one, { product: product.key })} anchor={`step-${step}`}>
                    {label}
                  </Link>
                ) : (
                  <Text size="small" weight={isNow ? 600 : 400} tone={isNow ? 'ink' : 'dim'}>
                    {label}
                  </Text>
                )}
                {note === undefined || note === '' ? null : (
                  <Text size="tiny" tone="faint">
                    {note}
                  </Text>
                )}
              </View>
            </Row>
          </View>
        );
      })}
    </View>
  );
  if (width !== 'phone') return ladder;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }}>
      {ladder}
    </ScrollView>
  );
}
