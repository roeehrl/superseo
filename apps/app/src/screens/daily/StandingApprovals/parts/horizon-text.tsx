/**
 * Visible text lines for "Runs alone until <date>" and "First stop: ..." alongside `<RunsAloneUntil board />`,
 * because `HorizonBoard` in `@superseo/screens` puts them only in the accessible label. Chapter 18a sections 5,
 * 8.9 and 8.10.
 */
import { designPhrases } from '@superseo/i18n';
import { useWords } from '@superseo/screens/define';
import type { RunsAlone } from '@superseo/screens/records';
import { Col, Text } from '@superseo/ui';

export function RunsAloneSummary({ data }: { data: RunsAlone }) {
  const { format, locale } = useWords();
  const { runsAloneUntil, firstStop } = designPhrases(locale);
  const stopText = (stop: NonNullable<RunsAlone['first_stop']>, withProduct: boolean) => {
    const owner = withProduct ? data.products.find((one) => one.product_id === stop.product_id)?.name : null;
    const what = owner ? `${owner} · ${stop.name}` : stop.name;
    return `${firstStop(format.day(stop.at))} (${what})`;
  };
  return (
    <Col gap={4} anchor="runs-alone-summary">
      {data.runs_alone_until === null ? null : (
        <Text weight={600}>
          {[
            `${runsAloneUntil(format.day(data.runs_alone_until))}.`,
            ...(data.first_stop === null ? [] : [stopText(data.first_stop, true)]),
          ].join(' ')}
        </Text>
      )}
      {data.products.map((product) =>
        product.runs_alone_until === null ? null : (
          <Text key={product.product_id} size="small" tone="dim">
            {[
              `${product.name}: ${runsAloneUntil(format.day(product.runs_alone_until))}.`,
              ...(product.first_stop === null ? [] : [stopText(product.first_stop, false)]),
            ].join(' ')}
          </Text>
        ),
      )}
    </Col>
  );
}
